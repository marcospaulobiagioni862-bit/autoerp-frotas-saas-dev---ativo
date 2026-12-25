import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { UnitOfWork } from '../db/uow';
import { AuditAction } from '../types/enums';
import type { AuthenticatedPrincipal } from './auth';

export type MaintenanceRuleScopeType = 'GLOBAL' | 'CATEGORY';

export interface MaintenanceAlertRule {
  id?:string;
  companyId:string;
  scopeType:MaintenanceRuleScopeType;
  scopeKey?:string;
  warningKm:number;
  urgentKm:number;
  warningDays:number;
  urgentDays:number;
  toleranceKm:number;
  toleranceDays:number;
  active:boolean;
  effectiveFrom:string;
  effectiveTo?:string;
  configured:boolean;
  updatedAt?:string;
}

export interface UpdateGlobalMaintenanceRuleInput {
  warningKm:number;
  urgentKm:number;
  warningDays:number;
  urgentDays:number;
  toleranceKm:number;
  toleranceDays:number;
  active?:boolean;
}

export class MaintenanceRuleValidationError extends Error {}

const DEFAULT_GLOBAL_RULE = {
  warningKm:1000,
  urgentKm:500,
  warningDays:15,
  urgentDays:7,
  toleranceKm:0,
  toleranceDays:0,
} as const;

const rows=(r:any):any[]=>Array.isArray(r?.rows)?r.rows:[];
const dateOnly=(v:unknown):string=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
const iso=(v:unknown):string=>v instanceof Date?v.toISOString():new Date(String(v)).toISOString();

function mapRow(row:any):MaintenanceAlertRule{
  return {
    id:String(row.id),companyId:String(row.company_id),scopeType:String(row.scope_type) as MaintenanceAlertRule['scopeType'],
    scopeKey:row.scope_key==null?undefined:String(row.scope_key),warningKm:Number(row.warning_km),urgentKm:Number(row.urgent_km),
    warningDays:Number(row.warning_days),urgentDays:Number(row.urgent_days),toleranceKm:Number(row.tolerance_km),
    toleranceDays:Number(row.tolerance_days),active:Boolean(row.active),effectiveFrom:dateOnly(row.effective_from),
    effectiveTo:row.effective_to?dateOnly(row.effective_to):undefined,configured:true,updatedAt:iso(row.updated_at),
  };
}

function validate(input:UpdateGlobalMaintenanceRuleInput):UpdateGlobalMaintenanceRuleInput{
  for(const [key,value] of Object.entries(input)){
    if(key==='active')continue;
    if(!Number.isInteger(value)||Number(value)<0)throw new MaintenanceRuleValidationError('Invalid maintenance rule');
  }
  if(input.warningKm<input.urgentKm||input.warningDays<input.urgentDays)throw new MaintenanceRuleValidationError('Warning threshold must be greater than or equal to urgent threshold');
  return input;
}

export async function findActiveGlobalMaintenanceRule(raw:any,companyId:string,today:string):Promise<MaintenanceAlertRule|undefined>{
  const row=rows(await raw.execute(sql`SELECT * FROM maintenance_rule_configs
    WHERE company_id=${companyId} AND scope_type='GLOBAL' AND scope_key IS NULL AND active=true
      AND effective_from<=${today} AND (effective_to IS NULL OR effective_to>=${today})
    ORDER BY effective_from DESC, updated_at DESC LIMIT 1`))[0];
  return row?mapRow(row):undefined;
}

function normalizeScope(scopeTypeRaw:string,scopeKeyRaw?:string):{scopeType:MaintenanceRuleScopeType;scopeKey:string|null}{
  const scopeType=String(scopeTypeRaw||'').trim().toUpperCase();
  if(scopeType==='GLOBAL'){
    if(scopeKeyRaw!==undefined&&String(scopeKeyRaw).trim()!==''&&String(scopeKeyRaw).trim().toUpperCase()!=='GLOBAL'){
      throw new MaintenanceRuleValidationError('Global scope must not define scopeKey');
    }
    return{scopeType:'GLOBAL',scopeKey:null};
  }
  if(scopeType==='CATEGORY'){
    const rawKey=String(scopeKeyRaw||'').trim();
    if(!rawKey||rawKey.length>120)throw new MaintenanceRuleValidationError('Invalid category scopeKey');
    const upper=rawKey.toUpperCase();
    const scopeKey=(upper==='CARRO'||upper==='MOTO')?upper:rawKey;
    return{scopeType:'CATEGORY',scopeKey};
  }
  throw new MaintenanceRuleValidationError('Unsupported maintenance rule scope');
}

export async function findActiveMaintenanceRule(raw:any,companyId:string,today:string,category?:string,vehicleType?:string):Promise<MaintenanceAlertRule|undefined>{
  const candidates:string[]=[];
  const cat=category?.trim();
  if(cat)candidates.push(cat);
  const vt=vehicleType?.trim().toUpperCase();
  if((vt==='CARRO'||vt==='MOTO')&&!candidates.includes(vt))candidates.push(vt);
  for(const key of candidates){
    const row=rows(await raw.execute(sql`SELECT * FROM maintenance_rule_configs
      WHERE company_id=${companyId} AND scope_type='CATEGORY' AND scope_key=${key} AND active=true
        AND effective_from<=${today} AND (effective_to IS NULL OR effective_to>=${today})
      ORDER BY effective_from DESC, updated_at DESC LIMIT 1`))[0];
    if(row)return mapRow(row);
  }
  return findActiveGlobalMaintenanceRule(raw,companyId,today);
}

export class MaintenanceRuleAuthority {
  static async list(companyId:string):Promise<MaintenanceAlertRule[]>{
    return UnitOfWork.run(companyId,async tx=>{
      const raw=tx.getRawTransaction?.();if(!raw)throw new Error('Maintenance rule persistence unavailable');
      const today=new Date().toISOString().slice(0,10);
      const persisted=rows(await raw.execute(sql`SELECT * FROM maintenance_rule_configs
        WHERE company_id=${companyId} AND scope_type IN ('GLOBAL','CATEGORY')
        ORDER BY CASE scope_type WHEN 'GLOBAL' THEN 0 ELSE 1 END, scope_key ASC NULLS FIRST`)).map(mapRow);
      const globalRule=persisted.find(r=>r.scopeType==='GLOBAL')||{companyId,scopeType:'GLOBAL' as const,...DEFAULT_GLOBAL_RULE,active:false,effectiveFrom:today,configured:false};
      const scoped=persisted.filter(r=>r.scopeType!=='GLOBAL');
      return [globalRule,...scoped];
    });
  }

  static async getGlobal(companyId:string):Promise<MaintenanceAlertRule>{
    return MaintenanceRuleAuthority.getByScope(companyId,'GLOBAL');
  }

  static async getByScope(companyId:string,scopeTypeRaw:string,scopeKeyRaw?:string):Promise<MaintenanceAlertRule>{
    const{scopeType,scopeKey}=normalizeScope(scopeTypeRaw,scopeKeyRaw);
    return UnitOfWork.run(companyId,async tx=>{
      const raw=tx.getRawTransaction?.();if(!raw)throw new Error('Maintenance rule persistence unavailable');
      const today=new Date().toISOString().slice(0,10);
      if(scopeType==='GLOBAL'){
        const configured=await findActiveGlobalMaintenanceRule(raw,companyId,today);
        return configured||{companyId,scopeType:'GLOBAL',...DEFAULT_GLOBAL_RULE,active:false,effectiveFrom:today,configured:false};
      }
      const row=rows(await raw.execute(sql`SELECT * FROM maintenance_rule_configs
        WHERE company_id=${companyId} AND scope_type='CATEGORY' AND scope_key=${scopeKey}
        ORDER BY effective_from DESC, updated_at DESC LIMIT 1`))[0];
      return row?mapRow(row):{companyId,scopeType:'CATEGORY',scopeKey:scopeKey||undefined,...DEFAULT_GLOBAL_RULE,active:false,effectiveFrom:today,configured:false};
    });
  }

  static async updateGlobal(p:AuthenticatedPrincipal,input:UpdateGlobalMaintenanceRuleInput):Promise<MaintenanceAlertRule>{
    return MaintenanceRuleAuthority.updateByScope(p,'GLOBAL',undefined,input);
  }

  static async updateByScope(p:AuthenticatedPrincipal,scopeTypeRaw:string,scopeKeyRaw:string|undefined,input:UpdateGlobalMaintenanceRuleInput):Promise<MaintenanceAlertRule>{
    const{scopeType,scopeKey}=normalizeScope(scopeTypeRaw,scopeKeyRaw);
    const clean=validate(input);
    return UnitOfWork.run(p.companyId,async tx=>{
      const raw=tx.getRawTransaction?.();if(!raw)throw new Error('Maintenance rule persistence unavailable');
      const now=new Date().toISOString(),today=now.slice(0,10);
      const beforeRow=scopeKey===null
        ?rows(await raw.execute(sql`SELECT * FROM maintenance_rule_configs
          WHERE company_id=${p.companyId} AND scope_type=${scopeType} AND scope_key IS NULL FOR UPDATE`))[0]
        :rows(await raw.execute(sql`SELECT * FROM maintenance_rule_configs
          WHERE company_id=${p.companyId} AND scope_type=${scopeType} AND scope_key=${scopeKey} FOR UPDATE`))[0];
      const before=beforeRow?mapRow(beforeRow):undefined;
      const id=before?.id||randomUUID();
      const savedRow=rows(await raw.execute(sql`INSERT INTO maintenance_rule_configs(
        id,company_id,scope_type,scope_key,warning_km,urgent_km,warning_days,urgent_days,tolerance_km,tolerance_days,
        active,effective_from,created_by,updated_by,created_at,updated_at
      ) VALUES(
        ${id},${p.companyId},${scopeType},${scopeKey},${clean.warningKm},${clean.urgentKm},${clean.warningDays},${clean.urgentDays},
        ${clean.toleranceKm},${clean.toleranceDays},${clean.active===undefined?true:Boolean(clean.active)},${today},
        ${p.userId},${p.userId},${now},${now}
      ) ON CONFLICT(company_id,scope_type,(COALESCE(scope_key,''))) DO UPDATE SET
        warning_km=excluded.warning_km,urgent_km=excluded.urgent_km,warning_days=excluded.warning_days,urgent_days=excluded.urgent_days,
        tolerance_km=excluded.tolerance_km,tolerance_days=excluded.tolerance_days,active=excluded.active,effective_from=excluded.effective_from,
        effective_to=NULL,updated_by=excluded.updated_by,updated_at=excluded.updated_at
      RETURNING *`))[0];
      if(!savedRow)throw new Error('Maintenance rule save failed');
      const saved=mapRow(savedRow);
      await tx.getAuditLogRepo().create({
        id:randomUUID(),companyId:p.companyId,entityName:'MaintenanceRule',entityId:id,
        action:before?AuditAction.UPDATE:AuditAction.CREATE,
        previousState:before?JSON.stringify(before):undefined,newState:JSON.stringify(saved),
        userId:p.userId,userName:p.name,timestamp:now,
      });
      return saved;
    });
  }
}

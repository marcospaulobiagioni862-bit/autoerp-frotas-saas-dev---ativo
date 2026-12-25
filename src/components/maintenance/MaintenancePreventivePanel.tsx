import { messageForUser } from '../../api/apiErrorPresentation';
import { formatDateBR, getCurrentISODate } from '../../shared/utils/date';
import React,{useEffect,useMemo,useState} from 'react';
import {AlertTriangle,Droplets,Plus,RefreshCw,Route,Wrench} from 'lucide-react';
import {MaintenancePreventiveClient} from '../../api/maintenancePreventiveClient';
import type {MaintenancePlan,OilChangeRecord,TireRecord,Vehicle,WorkOrder} from '../../types/entities';
import type {MaintenancePlanTemplate} from '../../server/maintenancePlanTemplateAuthority';
import type {MaintenanceAlertRule,MaintenanceRuleScopeType} from '../../server/maintenanceRuleAuthority';
import {VEHICLE_CATEGORIES} from '../../types/enums';
import {Badge,Button,Card,Input,ModalContainer} from '../ui';
import {MaintenanceSlaSummary} from './MaintenanceSlaSummary';

interface Props{vehicles:Vehicle[];workOrders:WorkOrder[];}
const today=getCurrentISODate;
function planBadge(p:MaintenancePlan){if(p.projectedStatus==='OVERDUE')return <Badge variant="danger">Vencida</Badge>;if(p.projectedStatus==='DUE')return <Badge variant="warning">Vence agora</Badge>;if(p.projectedStatus==='UPCOMING')return <Badge variant="warning">Próxima</Badge>;if(p.status==='PAUSED')return <Badge variant="neutral">Pausada</Badge>;return <Badge variant="success">Em dia</Badge>;}
function dueDetail(p:MaintenancePlan):string{const parts:string[]=[];if(p.remainingKm!==undefined)parts.push(p.remainingKm<0?`${Math.abs(p.remainingKm).toLocaleString('pt-BR')} km vencidos`:`faltam ${p.remainingKm.toLocaleString('pt-BR')} km`);if(p.remainingDays!==undefined)parts.push(p.remainingDays<0?`${Math.abs(p.remainingDays)} dia(s) vencidos`:`faltam ${p.remainingDays} dia(s)`);return parts.join(' • ');}
const CATEGORY_LABELS={ENGINE:'Motor',COOLING:'Arrefecimento',BRAKES:'Freios',TIRES_WHEELS:'Pneus e rodas',SUSPENSION_STEERING:'Suspensão e direção',TRANSMISSION:'Transmissão',ELECTRICAL:'Elétrica',AIR_CONDITIONING:'Ar-condicionado',SAFETY:'Segurança',GENERAL:'Geral'} as const;
const ACTION_LABELS={REPLACE:'Trocar',INSPECT:'Inspecionar',TEST:'Testar',MEASURE:'Medir',LUBRICATE:'Lubrificar',SERVICE:'Serviço'} as const;
const TIRE_POSITION_LABELS:Record<string,string>={
 DIANTEIRO_ESQUERDO:'Dianteiro esquerdo',DIANTEIRO_DIREITO:'Dianteiro direito',
 TRASEIRO_ESQUERDO:'Traseiro esquerdo',TRASEIRO_DIREITO:'Traseiro direito',ESTEPE:'Estepe',
};
const TIRE_STATUS_LABELS:Record<string,string>={
 ACTIVE:'Ativo',REMOVED:'Removido',REPLACED:'Substituído',DAMAGED:'Danificado',
};
const RULE_SCOPE_OPTIONS:Array<{value:string;label:string;scopeType:MaintenanceRuleScopeType;scopeKey?:string}>=[
 {value:'GLOBAL',label:'Global (padrão da frota)',scopeType:'GLOBAL'},
 {value:'CATEGORY:CARRO',label:'Tipo: Carro (CARRO)',scopeType:'CATEGORY',scopeKey:'CARRO'},
 {value:'CATEGORY:MOTO',label:'Tipo: Moto (MOTO)',scopeType:'CATEGORY',scopeKey:'MOTO'},
 ...VEHICLE_CATEGORIES.map(c=>({value:`CATEGORY:${c}`,label:`Categoria: ${c}`,scopeType:'CATEGORY' as const,scopeKey:c})),
];
const scopeValueOf=(r:{scopeType:MaintenanceRuleScopeType;scopeKey?:string})=>r.scopeType==='GLOBAL'?'GLOBAL':`CATEGORY:${r.scopeKey||''}`;

export const MaintenancePreventivePanel:React.FC<Props>=({vehicles,workOrders})=>{
 const[templates,setTemplates]=useState<MaintenancePlanTemplate[]>([]),[plans,setPlans]=useState<MaintenancePlan[]>([]),[oils,setOils]=useState<OilChangeRecord[]>([]),[tires,setTires]=useState<TireRecord[]>([]),[rules,setRules]=useState<MaintenanceAlertRule[]>([]),[selectedScope,setSelectedScope]=useState<string>('GLOBAL'),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const[section,setSection]=useState<'overview'|'vehicles'|'settings'>('overview');
 const[ruleWarningKm,setRuleWarningKm]=useState('1000'),[ruleUrgentKm,setRuleUrgentKm]=useState('500'),[ruleWarningDays,setRuleWarningDays]=useState('15'),[ruleUrgentDays,setRuleUrgentDays]=useState('7'),[ruleToleranceKm,setRuleToleranceKm]=useState('0'),[ruleToleranceDays,setRuleToleranceDays]=useState('0');
 const[planVehicle,setPlanVehicle]=useState(''),[planName,setPlanName]=useState('Troca de óleo'),[planKm,setPlanKm]=useState('10000'),[planDays,setPlanDays]=useState('180');
 const[applyVehicle,setApplyVehicle]=useState(''),[applyTemplate,setApplyTemplate]=useState('');
 const[filterVehicle,setFilterVehicle]=useState(''),[filterCategory,setFilterCategory]=useState(''),[filterType,setFilterType]=useState(''),[filterAction,setFilterAction]=useState(''),[filterStatus,setFilterStatus]=useState(''),[filterKm,setFilterKm]=useState(''),[filterDays,setFilterDays]=useState(''),[filterSearch,setFilterSearch]=useState('');
 const[templateEditorOpen,setTemplateEditorOpen]=useState(false),[templateEditing,setTemplateEditing]=useState<MaintenancePlanTemplate|null>(null);
 const[templateName,setTemplateName]=useState(''),[templateCategory,setTemplateCategory]=useState<MaintenancePlanTemplate['category']>('GENERAL'),[templateAction,setTemplateAction]=useState<MaintenancePlanTemplate['actionType']>('INSPECT'),[templateKm,setTemplateKm]=useState(''),[templateDays,setTemplateDays]=useState(''),[templatePriority,setTemplatePriority]=useState<'LOW'|'MEDIUM'|'HIGH'|'CRITICAL'>('MEDIUM'),[templateCost,setTemplateCost]=useState(''),[templateActive,setTemplateActive]=useState(false),[templateNotes,setTemplateNotes]=useState('');
 const[oilVehicle,setOilVehicle]=useState(''),[oilKm,setOilKm]=useState(''),[oilType,setOilType]=useState('5W30'),[oilBrand,setOilBrand]=useState(''),[oilQty,setOilQty]=useState('4'),[oilNextKm,setOilNextKm]=useState(''),[oilWo,setOilWo]=useState('');
 const[tireVehicle,setTireVehicle]=useState(''),[tirePosition,setTirePosition]=useState('DIANTEIRO_ESQUERDO'),[tireBrand,setTireBrand]=useState(''),[tireModel,setTireModel]=useState(''),[tireKm,setTireKm]=useState(''),[tireCost,setTireCost]=useState('0');
 const[linkTargetPlan,setLinkTargetPlan]=useState<MaintenancePlan|null>(null),[linkWorkOrderId,setLinkWorkOrderId]=useState(''),[linkModalError,setLinkModalError]=useState<string|null>(null);
 const[rotateTargetTire,setRotateTargetTire]=useState<TireRecord|null>(null),[rotateKm,setRotateKm]=useState(''),[rotatePosition,setRotatePosition]=useState(''),[rotateIntervalKm,setRotateIntervalKm]=useState('10000'),[rotateDate,setRotateDate]=useState(''),[rotateModalError,setRotateModalError]=useState<string|null>(null);
 const[removeTargetTire,setRemoveTargetTire]=useState<TireRecord|null>(null),[removeKm,setRemoveKm]=useState(''),[removeDate,setRemoveDate]=useState(''),[removeStatus,setRemoveStatus]=useState<'REMOVED'|'REPLACED'|'DAMAGED'>('REMOVED'),[removeReason,setRemoveReason]=useState(''),[removeModalError,setRemoveModalError]=useState<string|null>(null);
 const[removeTargetPlan,setRemoveTargetPlan]=useState<MaintenancePlan|null>(null),[removePlanReason,setRemovePlanReason]=useState(''),[removePlanModalError,setRemovePlanModalError]=useState<string|null>(null);
 const label=(id:string)=>{const v=vehicles.find(x=>x.id===id);return v?`${v.plate} — ${v.brand} ${v.model}`:id;};
 const applyRuleForm=(target:MaintenanceAlertRule)=>{setRuleWarningKm(String(target.warningKm));setRuleUrgentKm(String(target.urgentKm));setRuleWarningDays(String(target.warningDays));setRuleUrgentDays(String(target.urgentDays));setRuleToleranceKm(String(target.toleranceKm));setRuleToleranceDays(String(target.toleranceDays));};
 const currentScopeDef=useMemo(()=>RULE_SCOPE_OPTIONS.find(o=>o.value===selectedScope)||RULE_SCOPE_OPTIONS[0],[selectedScope]);
 const currentScopeRule=useMemo(()=>rules.find(r=>scopeValueOf(r)===selectedScope)||null,[rules,selectedScope]);
 const globalRule=useMemo(()=>rules.find(r=>r.scopeType==='GLOBAL')||null,[rules]);
 useEffect(()=>{const fallback=globalRule||{warningKm:1000,urgentKm:500,warningDays:15,urgentDays:7,toleranceKm:0,toleranceDays:0};applyRuleForm((currentScopeRule||fallback) as MaintenanceAlertRule);},[selectedScope,rules]);
 const load=async()=>{setLoading(true);setError(null);try{const[tpl,p,o,t,ruleList]=await Promise.all([MaintenancePreventiveClient.listTemplates(),MaintenancePreventiveClient.listPlans(),MaintenancePreventiveClient.listOilChanges(),MaintenancePreventiveClient.listTires(),MaintenancePreventiveClient.listRules()]);setTemplates(tpl);setPlans(p);setOils(o);setTires(t);setRules(ruleList);const first=vehicles[0];if(first){if(!planVehicle)setPlanVehicle(first.id);if(!applyVehicle||!vehicles.some(v=>v.id===applyVehicle))setApplyVehicle(first.id);if(!oilVehicle){setOilVehicle(first.id);setOilKm(String(first.currentKm));setOilNextKm(String(first.currentKm+10000));}if(!tireVehicle){setTireVehicle(first.id);setTireKm(String(first.currentKm));}}else if(applyVehicle)setApplyVehicle('');const activeTemplate=tpl.find(item=>item.active);if(!applyTemplate||!tpl.some(item=>item.id===applyTemplate&&item.active))setApplyTemplate(activeTemplate?.id||'');}catch(e){setError(messageForUser(e, 'Falha ao carregar preventivas.'));setTemplates([]);setPlans([]);setOils([]);setTires([]);setRules([]);}finally{setLoading(false);}};
 useEffect(()=>{void load();},[]);
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError(null);try{await fn();await load();}catch(e){setError(messageForUser(e, 'Operação preventiva falhou.'));}finally{setBusy(false);}};
 const due=plans.filter(p=>p.projectedStatus==='DUE'||p.projectedStatus==='OVERDUE').length;
 const activeTires=tires.filter(t=>t.status==='ACTIVE').length;
 const completedForOil=useMemo(()=>workOrders.filter(w=>w.status==='COMPLETED'&&w.vehicleId===oilVehicle&&w.exitKm!==undefined),[workOrders,oilVehicle]);
 const templateByPlan=useMemo(()=>{const byId=new Map(templates.map(t=>[t.id,t]));const byType=new Map(templates.map(t=>[t.maintenanceType,t]));return (p:MaintenancePlan)=>p.templateId?byId.get(p.templateId):byType.get(p.maintenanceType);},[templates]);
 const maintenanceTypes=useMemo(()=>Array.from(new Set<string>(plans.map(p=>p.maintenanceType))).sort((a,b)=>a.localeCompare(b,'pt-BR')),[plans]);
 const filteredPlans=useMemo(()=>{
 const statusOf=(p:MaintenancePlan)=>p.status==='PAUSED'?'PAUSED':p.projectedStatus||'OK';
 const urgency=(p:MaintenancePlan)=>({OVERDUE:0,DUE:1,UPCOMING:2,OK:3,PAUSED:4,COMPLETED:5}[statusOf(p)]??6);
 const kmLimit=filterKm.trim()===''?undefined:Number(filterKm),daysLimit=filterDays.trim()===''?undefined:Number(filterDays),query=filterSearch.trim().toLocaleLowerCase('pt-BR');
 return plans.filter(p=>{
 const template=templateByPlan(p),category=template?.category||'GENERAL',action=template?.actionType||'SERVICE';
 if(filterVehicle&&p.vehicleId!==filterVehicle)return false;
 if(filterCategory&&category!==filterCategory)return false;
 if(filterType&&p.maintenanceType!==filterType)return false;
 if(filterAction&&action!==filterAction)return false;
 if(filterStatus&&statusOf(p)!==filterStatus)return false;
 if(kmLimit!==undefined&&Number.isFinite(kmLimit)&&(p.remainingKm===undefined||p.remainingKm>kmLimit))return false;
 if(daysLimit!==undefined&&Number.isFinite(daysLimit)&&(p.remainingDays===undefined||p.remainingDays>daysLimit))return false;
 if(query&&!([p.name,p.maintenanceType,label(p.vehicleId),template?.name,CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS],ACTION_LABELS[action as keyof typeof ACTION_LABELS]].filter(Boolean).join(' ').toLocaleLowerCase('pt-BR').includes(query)))return false;
 return true;
 }).sort((a,b)=>{
 const rank=urgency(a)-urgency(b);if(rank)return rank;
 const ad=a.remainingDays??Number.POSITIVE_INFINITY,bd=b.remainingDays??Number.POSITIVE_INFINITY;if(ad!==bd)return ad-bd;
 const ak=a.remainingKm??Number.POSITIVE_INFINITY,bk=b.remainingKm??Number.POSITIVE_INFINITY;if(ak!==bk)return ak-bk;
 return a.name.localeCompare(b.name,'pt-BR');
 });
 },[plans,templateByPlan,filterVehicle,filterCategory,filterType,filterAction,filterStatus,filterKm,filterDays,filterSearch,vehicles]);
 const displayedPlans=section==='overview'?filteredPlans.slice(0,12):filteredPlans;
 const createPlan=async(e:React.FormEvent)=>{e.preventDefault();await run(async()=>{await MaintenancePreventiveClient.createPlan({vehicleId:planVehicle,name:planName,maintenanceType:planName.toUpperCase().replace(/\s+/g,'_'),intervalKm:planKm?Number(planKm):undefined,intervalDays:planDays?Number(planDays):undefined,priority:'MEDIUM'});});};
 const openTemplateEditor=(t?:MaintenancePlanTemplate)=>{
 setTemplateEditing(t||null);setTemplateName(t?.name||'');setTemplateCategory(t?.category||'GENERAL');setTemplateAction(t?.actionType||'INSPECT');setTemplateKm(t?.intervalKm===undefined?'':String(t.intervalKm));setTemplateDays(t?.intervalDays===undefined?'':String(t.intervalDays));setTemplatePriority(t?.priority||'MEDIUM');setTemplateCost(t?.estimatedCost===undefined?'':String(t.estimatedCost));setTemplateActive(Boolean(t?.active));setTemplateNotes(t?.notes||'');setError(null);setTemplateEditorOpen(true);
 };
 const saveTemplate=async(e:React.FormEvent)=>{e.preventDefault();const intervalKm=templateKm.trim()===''?undefined:Number(templateKm),intervalDays=templateDays.trim()===''?undefined:Number(templateDays),estimatedCost=templateCost.trim()===''?undefined:Number(templateCost);
 if(!templateName.trim()){setError('Informe o nome do item de manutenção.');return;}
 if((intervalKm!==undefined&&(!Number.isInteger(intervalKm)||intervalKm<=0))||(intervalDays!==undefined&&(!Number.isInteger(intervalDays)||intervalDays<=0))){setError('Informe intervalos positivos em KM/dias.');return;}
 if(estimatedCost!==undefined&&(!Number.isFinite(estimatedCost)||estimatedCost<0)){setError('Informe um custo estimado válido.');return;}
 if(templateActive&&intervalKm===undefined&&intervalDays===undefined){setError('Para ativar o item, defina intervalo por KM ou tempo.');return;}
 await run(async()=>{if(templateEditing){await MaintenancePreventiveClient.updateTemplate(templateEditing.id,{name:templateName.trim(),category:templateCategory,actionType:templateAction,intervalKm:intervalKm??null,intervalDays:intervalDays??null,priority:templatePriority,estimatedCost:estimatedCost??null,active:templateActive,notes:templateNotes.trim()||null});}else{await MaintenancePreventiveClient.createTemplate({name:templateName.trim(),category:templateCategory,actionType:templateAction,intervalKm,intervalDays,priority:templatePriority,estimatedCost,active:templateActive,notes:templateNotes.trim()||undefined});}if(templateActive)await MaintenancePreventiveClient.applyTemplatesToFleet();setTemplateEditorOpen(false);setTemplateEditing(null);});
 };
 const saveRuleForScope=async(e:React.FormEvent,active=true)=>{e.preventDefault();const values=[ruleWarningKm,ruleUrgentKm,ruleWarningDays,ruleUrgentDays,ruleToleranceKm,ruleToleranceDays].map(Number);if(values.some(v=>!Number.isInteger(v)||v<0)){setError('Informe valores inteiros iguais ou maiores que zero no Banco de Regras.');return;}const[warningKm,urgentKm,warningDays,urgentDays,toleranceKm,toleranceDays]=values;if(warningKm<urgentKm||warningDays<urgentDays){setError('O aviso antecipado deve ser maior ou igual ao aviso urgente.');return;}await run(async()=>{await MaintenancePreventiveClient.updateScopedRule(currentScopeDef.scopeType,currentScopeDef.scopeKey,{warningKm,urgentKm,warningDays,urgentDays,toleranceKm,toleranceDays,active});});};
 const createOil=async(e:React.FormEvent)=>{e.preventDefault();await run(async()=>{await MaintenancePreventiveClient.createOilChange({vehicleId:oilVehicle,workOrderId:oilWo||undefined,km:Number(oilKm),date:today(),oilType,oilBrand,quantity:Number(oilQty),filterChanged:true,nextKm:Number(oilNextKm)});});};
 const createTire=async(e:React.FormEvent)=>{e.preventDefault();await run(async()=>{await MaintenancePreventiveClient.createTire({vehicleId:tireVehicle,position:tirePosition,brand:tireBrand,model:tireModel,installationDate:today(),installationKm:Number(tireKm),cost:Number(tireCost)});});};
 const eligibleWorkOrdersForPlan=useMemo(()=>{
 if(!linkTargetPlan)return[];
 return workOrders.filter(w=>w.vehicleId===linkTargetPlan.vehicleId&&!['COMPLETED','CANCELLED','ARCHIVED'].includes(w.status));
 },[workOrders,linkTargetPlan]);
 const openLinkPlan=(p:MaintenancePlan)=>{
 setLinkTargetPlan(p);
 setLinkModalError(null);
 const eligible=workOrders.filter(w=>w.vehicleId===p.vehicleId&&!['COMPLETED','CANCELLED','ARCHIVED'].includes(w.status));
 setLinkWorkOrderId(eligible[0]?.id||'');
 };
 const submitLinkPlan=async(e:React.FormEvent)=>{
 e.preventDefault();
 if(!linkTargetPlan)return;
 if(!linkWorkOrderId){setLinkModalError('Selecione uma ordem de serviço elegível.');return;}
 setLinkModalError(null);
 await run(async()=>{
 await MaintenancePreventiveClient.linkWorkOrder(linkTargetPlan.id,linkWorkOrderId);
 setLinkTargetPlan(null);
 });
 };
 const openRotate=(t:TireRecord)=>{
 const v=vehicles.find(x=>x.id===t.vehicleId);
 const currentKm=v?.currentKm??t.installationKm;
 const initialKm=Math.max(currentKm,t.installationKm,t.lastRotationKm??0);
 setRotateTargetTire(t);
 setRotateKm(String(initialKm));
 const nextPos=Object.keys(TIRE_POSITION_LABELS).find(pos=>pos!==t.position)||'DIANTEIRO_DIREITO';
 setRotatePosition(nextPos);
 setRotateIntervalKm('10000');
 setRotateDate(today());
 setRotateModalError(null);
 };
 const submitRotate=async(e:React.FormEvent)=>{
 e.preventDefault();
 if(!rotateTargetTire)return;
 const v=vehicles.find(x=>x.id===rotateTargetTire.vehicleId);
 const kmNum=Number(rotateKm);
 if(!Number.isInteger(kmNum)||kmNum<0){setRotateModalError('Informe uma quilometragem válida.');return;}
 if(kmNum<rotateTargetTire.installationKm){setRotateModalError(`KM não pode ser menor que a instalação (${rotateTargetTire.installationKm.toLocaleString('pt-BR')} km).`);return;}
 if(v&&kmNum<v.currentKm){setRotateModalError(`KM não pode ser inferior ao odômetro atual do veículo (${v.currentKm.toLocaleString('pt-BR')} km).`);return;}
 if(!rotatePosition){setRotateModalError('Selecione a nova posição do pneu.');return;}
 if(rotatePosition===rotateTargetTire.position){setRotateModalError('A nova posição deve ser diferente da posição atual.');return;}
 const intervalKmNum=rotateIntervalKm.trim()?Number(rotateIntervalKm):10000;
 if(!Number.isInteger(intervalKmNum)||intervalKmNum<=0){setRotateModalError('Informe um intervalo de rodízio positivo.');return;}
 setRotateModalError(null);
 await run(async()=>{
 await MaintenancePreventiveClient.rotateTire(rotateTargetTire.id,{position:rotatePosition,km:kmNum,date:rotateDate||today(),intervalKm:intervalKmNum});
 setRotateTargetTire(null);
 });
 };
 const openRemove=(t:TireRecord)=>{
 const v=vehicles.find(x=>x.id===t.vehicleId);
 const currentKm=v?.currentKm??t.installationKm;
 const initialKm=Math.max(currentKm,t.installationKm,t.lastRotationKm??0);
 setRemoveTargetTire(t);
 setRemoveKm(String(initialKm));
 setRemoveDate(today());
 setRemoveStatus('REMOVED');
 setRemoveReason('');
 setRemoveModalError(null);
 };
 const submitRemove=async(e:React.FormEvent)=>{
 e.preventDefault();
 if(!removeTargetTire)return;
 const v=vehicles.find(x=>x.id===removeTargetTire.vehicleId);
 const kmNum=Number(removeKm);
 if(!Number.isInteger(kmNum)||kmNum<0){setRemoveModalError('Informe uma quilometragem válida.');return;}
 if(kmNum<removeTargetTire.installationKm){setRemoveModalError(`KM não pode ser menor que a instalação (${removeTargetTire.installationKm.toLocaleString('pt-BR')} km).`);return;}
 if(v&&kmNum<v.currentKm){setRemoveModalError(`KM não pode ser inferior ao odômetro atual do veículo (${v.currentKm.toLocaleString('pt-BR')} km).`);return;}
 if(!removeReason.trim()){setRemoveModalError('Informe a justificativa da remoção do pneu.');return;}
 setRemoveModalError(null);
 await run(async()=>{
 await MaintenancePreventiveClient.removeTire(removeTargetTire.id,{status:removeStatus,km:kmNum,date:removeDate||today(),reason:removeReason.trim()});
 setRemoveTargetTire(null);
 });
 };
 const openRemovePlan=(p:MaintenancePlan)=>{
 setRemoveTargetPlan(p);
 setRemovePlanReason('');
 setRemovePlanModalError(null);
 };
 const submitRemovePlan=async(e:React.FormEvent)=>{
 e.preventDefault();
 if(!removeTargetPlan)return;
 setRemovePlanModalError(null);
 await run(async()=>{
 await MaintenancePreventiveClient.removePlan(removeTargetPlan.id,removePlanReason.trim()||undefined);
 setRemoveTargetPlan(null);
 });
 };
 const occupyingTire=rotateTargetTire&&rotatePosition?tires.find(other=>other.vehicleId===rotateTargetTire.vehicleId&&other.id!==rotateTargetTire.id&&other.status==='ACTIVE'&&other.position===rotatePosition):null;
 return <div className="space-y-4">
 <div className="flex items-center justify-between"><div><h3 className="font-semibold flex items-center gap-2"><Wrench className="w-4 h-4"/>Preventivas, óleo e pneus</h3><p className="text-xs text-graphite-500">Operação diária separada das configurações da frota.</p></div><Button size="sm" variant="ghost" onClick={()=>void load()} icon={<RefreshCw className="w-4 h-4"/>}>Atualizar</Button></div>
 <div className="flex flex-wrap gap-2 rounded-xl border border-graphite-200 p-2 dark:border-graphite-800"><Button size="sm" variant={section==='overview'?'primary':'ghost'} onClick={()=>setSection('overview')}>Visão rápida</Button><Button size="sm" variant={section==='vehicles'?'primary':'ghost'} onClick={()=>setSection('vehicles')}>Por veículo</Button><Button size="sm" variant={section==='settings'?'primary':'ghost'} onClick={()=>setSection('settings')}>Configuração</Button></div>
 {error&&<div className="p-3 rounded-xl border border-error-border bg-error-bg text-error-text text-xs">{error}</div>}{loading&&<div className="p-6 text-center text-xs text-graphite-500">Carregando...</div>}
 {!loading&&<>
 {section==='overview'&&<>
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-3"><Card padding="sm"><span className="text-[11px] text-graphite-500">PLANOS ATIVOS</span><strong className="block text-2xl">{plans.filter(p=>p.status==='ACTIVE').length}</strong></Card><Card padding="sm"><span className="text-[11px] text-graphite-500">VENCIDAS / DEVIDAS</span><strong className="block text-2xl text-warning-icon">{due}</strong></Card><Card padding="sm"><span className="text-[11px] text-graphite-500">TROCAS DE ÓLEO</span><strong className="block text-2xl">{oils.length}</strong></Card><Card padding="sm"><span className="text-[11px] text-graphite-500">PNEUS ATIVOS</span><strong className="block text-2xl">{activeTires}</strong></Card></div>
 <MaintenanceSlaSummary vehicles={vehicles} workOrders={workOrders}/>
 </>}
 {section==='settings'&&<>
 <Card padding="md"><form onSubmit={e=>void saveRuleForScope(e,true)} className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><strong>Banco de Regras — alertas da frota</strong><p className="text-[11px] text-graphite-500">Regra por categoria/tipo (ex.: Moto) sobrescreve a regra global sem alterar código.</p></div><div className="flex flex-wrap items-center gap-2"><select aria-label="Escopo da regra de manutenção" className="rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={selectedScope} onChange={e=>setSelectedScope(e.target.value)}>{RULE_SCOPE_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select><Badge variant={currentScopeRule?.configured&&currentScopeRule.active?'success':'neutral'}>{currentScopeRule?.configured&&currentScopeRule.active?'Regra ativa':selectedScope==='GLOBAL'?'Valores sugeridos':'Herdando Global'}</Badge></div></div><div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2"><label className="block"><span className="mb-1 block text-[10px] font-semibold text-graphite-500">Aviso KM</span><Input aria-label="Aviso KM" type="number" min="0" value={ruleWarningKm} onChange={e=>setRuleWarningKm(e.target.value)} placeholder="Ex.: 1000"/></label><label className="block"><span className="mb-1 block text-[10px] font-semibold text-graphite-500">Urgente KM</span><Input aria-label="Urgente KM" type="number" min="0" value={ruleUrgentKm} onChange={e=>setRuleUrgentKm(e.target.value)} placeholder="Ex.: 500"/></label><label className="block"><span className="mb-1 block text-[10px] font-semibold text-graphite-500">Aviso dias</span><Input aria-label="Aviso dias" type="number" min="0" value={ruleWarningDays} onChange={e=>setRuleWarningDays(e.target.value)} placeholder="Ex.: 15"/></label><label className="block"><span className="mb-1 block text-[10px] font-semibold text-graphite-500">Urgente dias</span><Input aria-label="Urgente dias" type="number" min="0" value={ruleUrgentDays} onChange={e=>setRuleUrgentDays(e.target.value)} placeholder="Ex.: 7"/></label><label className="block"><span className="mb-1 block text-[10px] font-semibold text-graphite-500">Tolerância KM</span><Input aria-label="Tolerância KM" type="number" min="0" value={ruleToleranceKm} onChange={e=>setRuleToleranceKm(e.target.value)} placeholder="Ex.: 0"/></label><label className="block"><span className="mb-1 block text-[10px] font-semibold text-graphite-500">Tolerância dias</span><Input aria-label="Tolerância dias" type="number" min="0" value={ruleToleranceDays} onChange={e=>setRuleToleranceDays(e.target.value)} placeholder="Ex.: 0"/></label></div>{rules.filter(r=>r.configured&&r.active).length>0&&<div className="flex flex-wrap gap-1.5 text-[11px] text-graphite-500">{rules.filter(r=>r.configured&&r.active).map(r=><button key={scopeValueOf(r)} type="button" onClick={()=>setSelectedScope(scopeValueOf(r))} className={`rounded-full border px-2.5 py-0.5 transition ${scopeValueOf(r)===selectedScope?'border-primary-500 text-primary-600 dark:text-primary-400 font-semibold':'border-graphite-300 dark:border-graphite-700'}`}>{r.scopeType==='GLOBAL'?'Global':r.scopeKey}: {r.warningKm}/{r.urgentKm} km • {r.warningDays}/{r.urgentDays} d</button>)}</div>}<div className="flex justify-end gap-2">{currentScopeDef.scopeType!=='GLOBAL'&&currentScopeRule?.configured&&currentScopeRule.active&&<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={e=>void saveRuleForScope(e,false)}>Herdar regra global</Button>}<Button type="submit" size="sm" isLoading={busy}>{selectedScope==='GLOBAL'?'Salvar regra global':'Salvar regra do escopo'}</Button></div></form></Card>
 <Card padding="none"><div className="p-3 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><strong>Plano padrão da frota</strong><p className="text-[11px] text-graphite-500">Configure uma vez. Aplique um item a um veículo ou sincronize todos os itens ativos com a frota.</p></div><Button size="sm" onClick={()=>openTemplateEditor()} icon={<Plus className="w-4 h-4"/>}>Novo item</Button></div><div className="flex flex-wrap items-center gap-2"><select aria-label="Item preventivo para aplicação individual" className="min-w-48 rounded-lg border border-graphite-300 bg-white text-graphite-900 dark:bg-graphite-900 dark:text-graphite-100 p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={applyTemplate} onChange={e=>setApplyTemplate(e.target.value)}><option value="">Selecione o item</option>{templates.filter(t=>t.active).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><select aria-label="Veículo para aplicação individual" className="min-w-56 rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={applyVehicle} onChange={e=>setApplyVehicle(e.target.value)}><option value="">Selecione o veículo</option>{vehicles.map(v=><option key={v.id} value={v.id}>{label(v.id)}</option>)}</select><Button size="sm" variant="outline" disabled={busy||!applyVehicle||!applyTemplate} onClick={()=>void run(async()=>{await MaintenancePreventiveClient.applyTemplatesToVehicle(applyVehicle,applyTemplate);})}>Aplicar ao veículo</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>void run(async()=>{await MaintenancePreventiveClient.applyTemplatesToFleet();})}>Aplicar à frota</Button></div></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th className="p-3 text-left">Item</th><th className="p-3 text-left">Categoria / ação</th><th className="p-3 text-left">Intervalo KM</th><th className="p-3 text-left">Intervalo tempo</th><th className="p-3 text-left">Status</th><th className="p-3 text-right">Ação</th></tr></thead><tbody>{templates.map(t=><tr key={t.id} className="border-t"><td className="p-3"><strong>{t.name}</strong><div className="text-[10px] text-graphite-500">{t.code}</div></td><td className="p-3"><div>{CATEGORY_LABELS[t.category]}</div><div className="text-[10px] text-graphite-500">{ACTION_LABELS[t.actionType]}</div></td><td className="p-3 font-mono">{t.intervalKm===undefined?'Configurar':t.intervalKm.toLocaleString('pt-BR')+' km'}</td><td className="p-3 font-mono">{t.intervalDays===undefined?'—':t.intervalDays+' dias'}</td><td className="p-3"><Badge variant={t.active?'success':'neutral'}>{t.active?'Ativo':'Configurar'}</Badge></td><td className="p-3 text-right"><Button size="sm" variant="outline" disabled={busy} onClick={()=>openTemplateEditor(t)}>Editar</Button></td></tr>)}</tbody></table></div><div className="p-3 border-t text-[11px] text-graphite-500">Os intervalos devem seguir a política da frota e o manual do fabricante. O ERP não impõe valores técnicos universais.</div></Card>
 </>}
 {section==='vehicles'&&
 <div className="grid lg:grid-cols-3 gap-3">
 <Card padding="md"><form onSubmit={createPlan} className="space-y-2"><h4 className="font-semibold flex gap-2"><AlertTriangle className="w-4 h-4"/>Novo plano</h4><select className="w-full p-2 border rounded-lg bg-transparent text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={planVehicle} onChange={e=>setPlanVehicle(e.target.value)} required>{vehicles.map(v=><option key={v.id} value={v.id}>{label(v.id)}</option>)}</select><Input value={planName} onChange={e=>setPlanName(e.target.value)} placeholder="Item preventivo" required/><div className="grid grid-cols-2 gap-2"><Input type="number" min="1" value={planKm} onChange={e=>setPlanKm(e.target.value)} placeholder="Intervalo KM"/><Input type="number" min="1" value={planDays} onChange={e=>setPlanDays(e.target.value)} placeholder="Intervalo dias"/></div><Button type="submit" size="sm" isLoading={busy} icon={<Plus className="w-4 h-4"/>}>Criar plano</Button></form></Card>
 <Card padding="md"><form onSubmit={createOil} className="space-y-2"><h4 className="font-semibold flex gap-2"><Droplets className="w-4 h-4"/>Registrar óleo</h4><select className="w-full p-2 border rounded-lg bg-transparent text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={oilVehicle} onChange={e=>{setOilVehicle(e.target.value);const v=vehicles.find(x=>x.id===e.target.value);if(v){setOilKm(String(v.currentKm));setOilNextKm(String(v.currentKm+10000));setOilWo('');}}} required>{vehicles.map(v=><option key={v.id} value={v.id}>{label(v.id)}</option>)}</select><select className="w-full p-2 border rounded-lg bg-transparent text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={oilWo} onChange={e=>{setOilWo(e.target.value);const w=completedForOil.find(x=>x.id===e.target.value);if(w?.exitKm!==undefined){setOilKm(String(w.exitKm));setOilNextKm(String(w.exitKm+10000));}}}><option value="">Sem OS vinculada</option>{completedForOil.map(w=><option key={w.id} value={w.id}>{w.number} — {w.exitKm} km</option>)}</select><div className="grid grid-cols-2 gap-2"><Input type="number" value={oilKm} onChange={e=>setOilKm(e.target.value)} placeholder="KM" required/><Input type="number" value={oilNextKm} onChange={e=>setOilNextKm(e.target.value)} placeholder="Próximo KM" required/></div><div className="grid grid-cols-2 gap-2"><Input value={oilType} onChange={e=>setOilType(e.target.value)} placeholder="Tipo" required/><Input value={oilBrand} onChange={e=>setOilBrand(e.target.value)} placeholder="Marca" required/></div><Input type="number" min="0.001" step="0.001" value={oilQty} onChange={e=>setOilQty(e.target.value)} placeholder="Quantidade" required/><Button type="submit" size="sm" isLoading={busy}>Registrar troca</Button></form></Card>
 <Card padding="md"><form onSubmit={createTire} className="space-y-2"><h4 className="font-semibold flex gap-2"><Wrench className="w-4 h-4"/>Instalar pneu</h4><select className="w-full p-2 border rounded-lg bg-transparent text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={tireVehicle} onChange={e=>{setTireVehicle(e.target.value);const v=vehicles.find(x=>x.id===e.target.value);if(v)setTireKm(String(v.currentKm));}} required>{vehicles.map(v=><option key={v.id} value={v.id}>{label(v.id)}</option>)}</select><Input value={tirePosition} onChange={e=>setTirePosition(e.target.value)} placeholder="Posição" required/><div className="grid grid-cols-2 gap-2"><Input value={tireBrand} onChange={e=>setTireBrand(e.target.value)} placeholder="Marca" required/><Input value={tireModel} onChange={e=>setTireModel(e.target.value)} placeholder="Modelo" required/></div><div className="grid grid-cols-2 gap-2"><Input type="number" value={tireKm} onChange={e=>setTireKm(e.target.value)} placeholder="KM instalação" required/><Input type="number" min="0" step="0.01" value={tireCost} onChange={e=>setTireCost(e.target.value)} placeholder="Custo" required/></div><Button type="submit" size="sm" isLoading={busy}>Instalar pneu</Button></form></Card>
 </div>
 }
 {(section==='overview'||section==='vehicles')&&
 <Card padding="none"><div className="p-3 border-b border-graphite-100 dark:border-graphite-800"><div className="flex flex-wrap items-center justify-between gap-2"><div><strong>{section==='overview'?'Próximas manutenções':'Planos preventivos'}</strong><p className="text-[11px] text-graphite-500">{section==='overview'?'Mostrando primeiro o que exige atenção.':'Filtros combináveis; lista ordenada por urgência.'}</p></div><Badge variant="neutral">{section==='overview'?displayedPlans.length+' prioritárias':filteredPlans.length+' de '+plans.length}</Badge></div><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
 <select aria-label="Filtrar por veículo" className="rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={filterVehicle} onChange={e=>setFilterVehicle(e.target.value)}><option value="">Todos os veículos</option>{vehicles.map(v=><option key={v.id} value={v.id}>{label(v.id)}</option>)}</select>
 <select aria-label="Filtrar por categoria" className="rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={filterCategory} onChange={e=>setFilterCategory(e.target.value)}><option value="">Todas as categorias</option>{Object.entries(CATEGORY_LABELS).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select>
 <select aria-label="Filtrar por tipo" className="rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={filterType} onChange={e=>setFilterType(e.target.value)}><option value="">Todos os tipos/itens</option>{maintenanceTypes.map(value=><option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select>
 <select aria-label="Filtrar por ação" className="rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={filterAction} onChange={e=>setFilterAction(e.target.value)}><option value="">Todas as ações</option>{Object.entries(ACTION_LABELS).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select>
 <select aria-label="Filtrar por status" className="rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}><option value="">Todos os status</option><option value="OVERDUE">Vencida</option><option value="DUE">Vence agora</option><option value="UPCOMING">Próxima</option><option value="OK">Em dia</option><option value="PAUSED">Pausada</option></select>
 <Input type="number" min="0" value={filterKm} onChange={e=>setFilterKm(e.target.value)} placeholder="Até X km restantes"/>
 <Input type="number" min="0" value={filterDays} onChange={e=>setFilterDays(e.target.value)} placeholder="Até X dias restantes"/>
 <div className="flex gap-2"><Input value={filterSearch} onChange={e=>setFilterSearch(e.target.value)} placeholder="Buscar plano, veículo..."/><Button size="sm" variant="ghost" type="button" onClick={()=>{setFilterVehicle('');setFilterCategory('');setFilterType('');setFilterAction('');setFilterStatus('');setFilterKm('');setFilterDays('');setFilterSearch('');}}>Limpar</Button></div>
 </div></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th className="p-3 text-left">Veículo</th><th className="p-3 text-left">Plano</th><th className="p-3 text-left">Próximo</th><th className="p-3 text-left">Status</th><th className="p-3 text-right">Ações</th></tr></thead><tbody>{displayedPlans.map(p=><tr key={p.id} className="border-t"><td className="p-3">{label(p.vehicleId)}</td><td className="p-3"><strong>{p.name}</strong><div className="text-graphite-500">{p.maintenanceType.replaceAll('_',' ')}</div><div className="text-[10px] text-graphite-400">{CATEGORY_LABELS[(templateByPlan(p)?.category||'GENERAL') as keyof typeof CATEGORY_LABELS]} • {ACTION_LABELS[(templateByPlan(p)?.actionType||'SERVICE') as keyof typeof ACTION_LABELS]}</div></td><td className="p-3 font-mono">{p.nextDueKm!==undefined?`${p.nextDueKm.toLocaleString('pt-BR')} km`:''}{p.nextDueKm!==undefined&&p.nextDueDate?' • ':''}{p.nextDueDate?formatDateBR(p.nextDueDate):''}</td><td className="p-3">{planBadge(p)}<div className="text-[10px] text-graphite-500 mt-1">{dueDetail(p)}</div></td><td className="p-3"><div className="flex justify-end gap-1"><Button size="sm" variant="ghost" onClick={()=>openLinkPlan(p)} icon={<Route className="w-3.5 h-3.5"/>}>Vincular OS</Button>{p.status==='ACTIVE'?<Button size="sm" variant="ghost" onClick={()=>void run(async()=>{await MaintenancePreventiveClient.pausePlan(p.id);})}>Pausar</Button>:p.status==='PAUSED'?<Button size="sm" onClick={()=>void run(async()=>{await MaintenancePreventiveClient.resumePlan(p.id);})}>Retomar</Button>:null}<Button size="sm" variant="ghost" className="text-red-600 hover:text-red-700 dark:text-red-400" onClick={()=>openRemovePlan(p)}>Remover</Button></div></td></tr>)}{displayedPlans.length===0&&<tr><td colSpan={5} className="p-6 text-center text-graphite-500">Nenhum plano corresponde aos filtros selecionados.</td></tr>}</tbody></table></div></Card>
 }
 {section==='vehicles'&&
 <div className="grid lg:grid-cols-2 gap-3"><Card padding="none"><div className="p-3 font-semibold">Histórico de óleo</div>{oils.slice(0,12).map(o=><div key={o.id} className="p-3 border-t text-xs flex justify-between"><span>{label(o.vehicleId)} • {o.oilBrand} {o.oilType}</span><span className="font-mono">{o.km.toLocaleString('pt-BR')} → {o.nextKm.toLocaleString('pt-BR')} km</span></div>)}</Card><Card padding="none"><div className="p-3 font-semibold">Pneus</div>{tires.slice(0,16).map(t=><div key={t.id} className="p-3 border-t text-xs flex items-center justify-between gap-2"><div><strong>{label(t.vehicleId)}</strong><div className="text-graphite-500">{TIRE_POSITION_LABELS[t.position]||'Posição não informada'} • {t.brand} {t.model} • {TIRE_STATUS_LABELS[t.status]||'Status não informado'}</div></div>{t.status==='ACTIVE'&&<div className="flex gap-1"><Button size="sm" variant="ghost" onClick={()=>openRotate(t)}>Rodízio</Button><Button size="sm" variant="danger" onClick={()=>openRemove(t)}>Remover</Button></div>}</div>)}</Card></div>}
 </>}
 {templateEditorOpen&&<ModalContainer isOpen={templateEditorOpen} onClose={()=>{if(!busy)setTemplateEditorOpen(false);}} title={templateEditing?'Editar item do plano':'Novo item do plano'} maxWidth="md"><form onSubmit={saveTemplate} className="space-y-4">
 <div><label className="mb-1 block text-xs font-semibold">Nome do item *</label><Input value={templateName} onChange={e=>setTemplateName(e.target.value)} placeholder="Ex.: Limpeza de bicos" required/></div>
 <div className="grid grid-cols-2 gap-3"><div><label className="mb-1 block text-xs font-semibold">Categoria</label><select className="w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-sm dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={templateCategory} onChange={e=>setTemplateCategory(e.target.value as MaintenancePlanTemplate['category'])}>{Object.entries(CATEGORY_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div><div><label className="mb-1 block text-xs font-semibold">Ação padrão</label><select className="w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-sm dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={templateAction} onChange={e=>setTemplateAction(e.target.value as MaintenancePlanTemplate['actionType'])}>{Object.entries(ACTION_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div></div>
 <div className="grid grid-cols-2 gap-3"><div><label className="mb-1 block text-xs font-semibold">Intervalo KM</label><Input type="number" min="1" value={templateKm} onChange={e=>setTemplateKm(e.target.value)} placeholder="Ex.: 10000"/></div><div><label className="mb-1 block text-xs font-semibold">Intervalo em dias</label><Input type="number" min="1" value={templateDays} onChange={e=>setTemplateDays(e.target.value)} placeholder="Ex.: 180"/></div></div>
 <div className="grid grid-cols-2 gap-3"><div><label className="mb-1 block text-xs font-semibold">Prioridade</label><select className="w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-sm dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={templatePriority} onChange={e=>setTemplatePriority(e.target.value as 'LOW'|'MEDIUM'|'HIGH'|'CRITICAL')}><option value="LOW">Baixa</option><option value="MEDIUM">Média</option><option value="HIGH">Alta</option><option value="CRITICAL">Crítica</option></select></div><div><label className="mb-1 block text-xs font-semibold">Custo estimado</label><Input type="number" min="0" step="0.01" value={templateCost} onChange={e=>setTemplateCost(e.target.value)} placeholder="Opcional"/></div></div>
 <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={templateActive} onChange={e=>setTemplateActive(e.target.checked)}/>Ativo para a frota</label>
 <div><label className="mb-1 block text-xs font-semibold">Observações</label><textarea className="min-h-20 w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-sm dark:border-graphite-700" value={templateNotes} onChange={e=>setTemplateNotes(e.target.value)} placeholder="Observações opcionais"/></div>
 <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={busy} onClick={()=>setTemplateEditorOpen(false)}>Cancelar</Button><Button type="submit" isLoading={busy}>Salvar item</Button></div>
 </form></ModalContainer>}
 {linkTargetPlan&&<ModalContainer isOpen={Boolean(linkTargetPlan)} onClose={()=>{if(!busy)setLinkTargetPlan(null);}} title="Vincular Ordem de Serviço ao Plano" maxWidth="md"><form onSubmit={submitLinkPlan} className="space-y-4">
 <div className="rounded-lg bg-graphite-50 p-3 text-xs dark:bg-graphite-900/60 border border-graphite-200 dark:border-graphite-800 space-y-1">
 <div className="font-semibold text-graphite-800 dark:text-graphite-200">{label(linkTargetPlan.vehicleId)}</div>
 <div className="text-graphite-600 dark:text-graphite-400">Plano: <strong>{linkTargetPlan.name}</strong> ({linkTargetPlan.maintenanceType.replaceAll('_',' ')})</div>
 {linkTargetPlan.nextDueKm!==undefined&&<div className="text-graphite-500 font-mono">Vencimento previsto: {linkTargetPlan.nextDueKm.toLocaleString('pt-BR')} km</div>}
 </div>
 {linkModalError&&<div className="p-2.5 rounded-lg border border-error-border bg-error-bg text-error-text text-xs">{linkModalError}</div>}
 {eligibleWorkOrdersForPlan.length===0?<div className="rounded-lg border border-warning-border bg-warning-bg p-3 text-xs text-warning-text space-y-2">
 <p>Não há ordem de serviço aberta para este veículo no momento.</p>
 <p className="text-[11px] text-warning-text ">Para vincular, acesse a aba de Ordens de Serviço, clique em Nova OS para este veículo e depois retorne para vincular.</p>
 </div>:<div className="space-y-1">
 <label className="mb-1 block text-xs font-semibold">Ordem de Serviço elegível *</label>
 <select className="w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={linkWorkOrderId} onChange={e=>setLinkWorkOrderId(e.target.value)} required>
 {eligibleWorkOrdersForPlan.map(w=><option key={w.id} value={w.id}>OS #{w.number} — {w.description||'Serviço em andamento'} (Aberta em {formatDateBR(w.openedAt||w.createdAt)} • KM {w.entryKm?.toLocaleString('pt-BR')})</option>)}
 </select>
 <p className="text-[11px] text-graphite-500 mt-1">Ao vincular, a execução desta OS avançará o ciclo preventivo deste plano.</p>
 </div>}
 <div className="flex justify-end gap-2 pt-2">
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>setLinkTargetPlan(null)}>Cancelar</Button>
 <Button type="submit" isLoading={busy} disabled={eligibleWorkOrdersForPlan.length===0||!linkWorkOrderId}>Vincular OS</Button>
 </div>
 </form></ModalContainer>}
 {rotateTargetTire&&<ModalContainer isOpen={Boolean(rotateTargetTire)} onClose={()=>{if(!busy)setRotateTargetTire(null);}} title="Rodízio de Pneu" maxWidth="md"><form onSubmit={submitRotate} className="space-y-4">
 <div className="rounded-lg bg-graphite-50 p-3 text-xs dark:bg-graphite-900/60 border border-graphite-200 dark:border-graphite-800 space-y-1">
 <div className="font-semibold">{label(rotateTargetTire.vehicleId)}</div>
 <div className="text-graphite-600 dark:text-graphite-400">Pneu: <strong>{rotateTargetTire.brand} {rotateTargetTire.model}</strong> • Posição atual: <strong>{TIRE_POSITION_LABELS[rotateTargetTire.position]||rotateTargetTire.position}</strong></div>
 <div className="text-[11px] text-graphite-500 font-mono">Instalado aos {rotateTargetTire.installationKm.toLocaleString('pt-BR')} km • Último rodízio: {rotateTargetTire.lastRotationKm!==undefined?`${rotateTargetTire.lastRotationKm.toLocaleString('pt-BR')} km`:'Nenhum'}</div>
 </div>
 {rotateModalError&&<div className="p-2.5 rounded-lg border border-error-border bg-error-bg text-error-text text-xs">{rotateModalError}</div>}
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="mb-1 block text-xs font-semibold">Nova posição *</label>
 <select className="w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={rotatePosition} onChange={e=>setRotatePosition(e.target.value)} required>
 {Object.entries(TIRE_POSITION_LABELS).map(([key,text])=><option key={key} value={key} disabled={key===rotateTargetTire.position}>{text}{key===rotateTargetTire.position?' (Atual)':''}</option>)}
 </select>
 </div>
 <div>
 <label className="mb-1 block text-xs font-semibold">KM do rodízio *</label>
 <Input type="number" min={rotateTargetTire.installationKm} value={rotateKm} onChange={e=>setRotateKm(e.target.value)} placeholder="KM atual" required/>
 </div>
 </div>
 {occupyingTire&&<div className="rounded-lg border border-warning-border bg-warning-bg p-2.5 text-xs text-warning-text ">
 ⚠️ A posição <strong>{TIRE_POSITION_LABELS[rotatePosition]||rotatePosition}</strong> já possui o pneu <strong>{occupyingTire.brand} {occupyingTire.model}</strong>. Lembre-se de rodiciar a outra unidade para manter o controle coerente.
 </div>}
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="mb-1 block text-xs font-semibold">Data do rodízio</label>
 <Input type="date" value={rotateDate} onChange={e=>setRotateDate(e.target.value)} required/>
 </div>
 <div>
 <label className="mb-1 block text-xs font-semibold">Próximo rodízio (a cada X km)</label>
 <Input type="number" min="1000" step="1000" value={rotateIntervalKm} onChange={e=>setRotateIntervalKm(e.target.value)} placeholder="10000"/>
 </div>
 </div>
 <p className="text-[11px] text-graphite-500">O rodízio registrará leitura oficial de KM no histórico do veículo.</p>
 <div className="flex justify-end gap-2 pt-2">
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>setRotateTargetTire(null)}>Cancelar</Button>
 <Button type="submit" isLoading={busy}>Confirmar rodízio</Button>
 </div>
 </form></ModalContainer>}
 {removeTargetTire&&<ModalContainer isOpen={Boolean(removeTargetTire)} onClose={()=>{if(!busy)setRemoveTargetTire(null);}} title="Remover Pneu" maxWidth="md"><form onSubmit={submitRemove} className="space-y-4">
 <div className="rounded-lg bg-graphite-50 p-3 text-xs dark:bg-graphite-900/60 border border-graphite-200 dark:border-graphite-800 space-y-1">
 <div className="font-semibold">{label(removeTargetTire.vehicleId)}</div>
 <div className="text-graphite-600 dark:text-graphite-400">Pneu: <strong>{removeTargetTire.brand} {removeTargetTire.model}</strong> • Posição: <strong>{TIRE_POSITION_LABELS[removeTargetTire.position]||removeTargetTire.position}</strong></div>
 <div className="text-[11px] text-graphite-500 font-mono">Instalação: {removeTargetTire.installationKm.toLocaleString('pt-BR')} km ({formatDateBR(removeTargetTire.installationDate)})</div>
 </div>
 {removeModalError&&<div className="p-2.5 rounded-lg border border-error-border bg-error-bg text-error-text text-xs">{removeModalError}</div>}
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="mb-1 block text-xs font-semibold">Destino / Situação *</label>
 <select className="w-full rounded-lg border border-graphite-300 bg-transparent p-2 text-xs dark:border-graphite-700 text-graphite-900 dark:text-graphite-100 dark:[color-scheme:dark] [&>option]:bg-white [&>option]:text-graphite-900 dark:[&>option]:bg-graphite-900 dark:[&>option]:text-graphite-100" value={removeStatus} onChange={e=>setRemoveStatus(e.target.value as 'REMOVED'|'REPLACED'|'DAMAGED')} required>
 <option value="REMOVED">Removido (Estoque / Reserva)</option>
 <option value="REPLACED">Substituído por novo</option>
 <option value="DAMAGED">Danificado / Descarte</option>
 </select>
 </div>
 <div>
 <label className="mb-1 block text-xs font-semibold">KM da remoção *</label>
 <Input type="number" min={removeTargetTire.installationKm} value={removeKm} onChange={e=>setRemoveKm(e.target.value)} placeholder="KM remoção" required/>
 </div>
 </div>
 <div>
 <label className="mb-1 block text-xs font-semibold">Data da remoção *</label>
 <Input type="date" value={removeDate} onChange={e=>setRemoveDate(e.target.value)} required/>
 </div>
 <div>
 <label className="mb-1 block text-xs font-semibold">Motivo da remoção *</label>
 <Input value={removeReason} onChange={e=>setRemoveReason(e.target.value)} placeholder="Ex.: Desgaste por quilometragem, furo irrecuperável, bolha..." required/>
 </div>
 <div className="flex justify-end gap-2 pt-2">
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>setRemoveTargetTire(null)}>Cancelar</Button>
 <Button type="submit" variant="danger" isLoading={busy}>Confirmar remoção</Button>
 </div>
 </form></ModalContainer>}
 {removeTargetPlan&&<ModalContainer isOpen={Boolean(removeTargetPlan)} onClose={()=>{if(!busy)setRemoveTargetPlan(null);}} title="Remover Plano Preventivo" maxWidth="md"><form onSubmit={submitRemovePlan} className="space-y-4">
 <div className="rounded-lg bg-graphite-50 p-3 text-xs dark:bg-graphite-900/60 border border-graphite-200 dark:border-graphite-800 space-y-1">
 <div className="font-semibold">{label(removeTargetPlan.vehicleId)}</div>
 <div className="text-graphite-600 dark:text-graphite-400">Plano: <strong>{removeTargetPlan.name}</strong> ({removeTargetPlan.maintenanceType.replaceAll('_',' ')})</div>
 {removeTargetPlan.nextDueKm!==undefined&&<div className="text-[11px] text-graphite-500 font-mono">Próxima manutenção prevista: {removeTargetPlan.nextDueKm.toLocaleString('pt-BR')} km</div>}
 </div>
 <div className="rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-900/50 dark:bg-blue-950/30 p-3 text-xs text-blue-800 dark:text-blue-300 space-y-1">
 <p className="font-medium">O histórico de manutenções e Ordens de Serviço vinculadas a este veículo será preservado integralmente.</p>
 <p className="text-[11px] opacity-90">Este plano será arquivado e deixará de gerar alertas preventivos ou ser recriado pela aplicação de templates à frota.</p>
 </div>
 {removePlanModalError&&<div className="p-2.5 rounded-lg border border-error-border bg-error-bg text-error-text text-xs">{removePlanModalError}</div>}
 <div>
 <label className="mb-1 block text-xs font-semibold">Motivo da remoção (opcional)</label>
 <Input value={removePlanReason} onChange={e=>setRemovePlanReason(e.target.value)} placeholder="Ex.: Veículo não utiliza este componente, item descontinuado..."/>
 </div>
 <div className="flex justify-end gap-2 pt-2">
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>setRemoveTargetPlan(null)}>Cancelar</Button>
 <Button type="submit" variant="danger" isLoading={busy}>Confirmar remoção</Button>
 </div>
 </form></ModalContainer>}
 </div>;
};

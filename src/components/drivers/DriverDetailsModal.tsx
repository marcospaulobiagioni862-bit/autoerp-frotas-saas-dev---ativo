import { messageForUser } from '../../api/apiErrorPresentation';
import React, { useEffect, useMemo, useState } from 'react';
import {
 Activity,
 AlertTriangle,
 Calendar,
 Car,
 Check,
 Clock,
 Copy,
 CreditCard,
 DollarSign,
 Download,
 Edit,
 ExternalLink,
 Eye,
 File,
 FileText,
 FolderOpen,
 Lock,
 Mail,
 MapPin,
 MessageSquare,
 Phone,
 Plus,
 ShieldAlert,
 Trash2,
 Unlock,
 User,
} from 'lucide-react';
import {
 Badge,
 Button,
 Card,
 ConfirmDialog,
 DateInput,
 Input,
 ModalContainer,
 Select,
 Skeleton,
} from '../ui';
import { DriverClient } from '../../api/driverClient';
import { formatPhone, formatCep, cleanPhoneDigits } from '../../shared/utils/phoneAndZipCode';
import {
 WhatsappClient,
 type WhatsappOutboxItem,
 type WhatsappTaskProposal,
 type WhatsappObservabilitySummary,
} from '../../api/whatsappClient';
import { AttachmentClient } from '../../api/attachmentClient';
import { DriverHealthClient } from '../../api/driverHealthClient';
import { DriverFormTokenClient } from '../../api/driverFormTokenClient';
import { VehicleClient } from '../../api/vehicleClient';
import { DocumentClient } from '../../api/documentClient';
import { FileUpload } from '../documents/FileUpload';
import { AttachmentList } from '../documents/AttachmentList';
import { DocumentPreviewModal } from '../documents/DocumentPreviewModal';
import { DocumentCenterModal } from '../documents/DocumentCenterModal';
import { EntityFileGallery } from '../documents/EntityFileGallery';
import { DocumentStatus, DriverStatus } from '../../types/enums';
import type { Driver, DriverHealthAndEmergency, FileAttachment } from '../../types/entities';
import { formatCurrencyBRL } from '../../shared/utils/currency';
import {
 DriverLegacyDetailsBridge,
 evaluateDriverCnhAlert,
 type DriverLegacyDetailedSummary,
} from './DriverLegacyDetailsBridge';
import { useDocumentAlertSettings } from '../../hooks/useDocumentAlertSettings';
import { DriverProfilePhoto } from './DriverProfilePhoto';
import { DriverCnhDocumentCard } from './DriverCnhDocumentCard';
import {
 createWhatsappTaskProposalCounts,
 filterWhatsappTaskProposals,
 type WhatsappTaskProposalFilter,
} from './whatsappTaskProposalTriage';

interface DriverDetailsModalProps {
 isOpen: boolean;
 onClose: () => void;
 driverId: string | null;
 onSelectVehicle?: (vehicleId: string) => void;
 onDriverUpdated?: () => void;
 onRenewCnh?: (driverId: string) => void;
 onEditDriver?: (driver: Driver) => void;
}

const DRIVER_AUDIT_FIELD_LABELS: Record<string, string> = {
 fullName: 'Nome',
 cpf: 'CPF',
 rg: 'RG',
 birthDate: 'Nascimento',
 phone: 'Telefone',
 whatsapp: 'WhatsApp',
 email: 'E-mail',
 address: 'Endereço',
 cnhNumber: 'CNH',
 cnhCategory: 'Categoria CNH',
 cnhExpiration: 'Validade CNH',
 cnhEar: 'EAR',
 appPlatforms: 'Plataformas',
 status: 'Status',
 currentVehicleId: 'Veículo atual',
 currentContractId: 'Contrato atual',
 notes: 'Observações',
};

const DRIVER_STATUS_LABELS:Record<string,string>={
 ACTIVE:'Ativo',INACTIVE:'Inativo',PENDING:'Pendente',PENDING_DOCS:'Documentação pendente',BLOCKED:'Bloqueado',ARCHIVED:'Arquivado',
};
const SECURITY_DEPOSIT_STATUS_LABELS:Record<string,string>={
 PENDING:'Pendente',RECEIVED:'Recebida',PARTIALLY_USED:'Utilizada parcialmente',USED:'Utilizada',RETURNED:'Devolvida',PARTIALLY_RETURNED:'Devolvida parcialmente',REVERSED:'Estornada',
};
const COMMUNICATION_TYPE_LABELS:Record<string,string>={
 RENT_CHARGE:'Cobrança de locação',DUE_REMINDER:'Lembrete de vencimento',TICKET_ALERT:'Aviso de multa',MAINTENANCE_ALERT:'Aviso de manutenção',CUSTOM:'Mensagem personalizada',
};
const COMMUNICATION_STATUS_LABELS:Record<string,string>={
 DRAFT:'Rascunho',OPENED_IN_WHATSAPP:'Aberta no WhatsApp',MANUALLY_CONFIRMED_SENT:'Envio confirmado manualmente',
};
const AUDIT_ACTION_LABELS:Record<string,string>={
 CREATE:'Criação',UPDATE:'Atualização',PAY:'Pagamento',RECEIVE:'Recebimento',PARTIAL_PAYMENT:'Pagamento parcial',
 REVERSE:'Estorno',PARTIAL_REVERSE:'Estorno parcial',CANCEL:'Cancelamento',RENEGOTIATE:'Renegociação',
 ARCHIVE:'Arquivamento',RESTORE:'Restauração',DELETE:'Exclusão',
};
const driverStatusText=(value:unknown)=>DRIVER_STATUS_LABELS[String(value||'')]||'Não informado';

function parseAuditState(value?: string): Record<string, unknown> | null {
 if (!value) return null;
 try {
 const parsed = JSON.parse(value);
 return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
 } catch {
 return null;
 }
}

function auditChangeSummary(previousState?: string, newState?: string): { fields: string[]; statusTransition?: string } {
 const previous = parseAuditState(previousState);
 const next = parseAuditState(newState);
 if (!previous && !next) return { fields: [] };
 const keys = Array.from(new Set([...Object.keys(previous || {}), ...Object.keys(next || {})]));
 const changed = keys.filter((key) => JSON.stringify(previous?.[key]) !== JSON.stringify(next?.[key]));
 const fields = changed.map((key) => DRIVER_AUDIT_FIELD_LABELS[key] || key);
 const previousStatus = previous?.status;
 const nextStatus = next?.status;
 const statusTransition =
 changed.includes('status') &&
 typeof previousStatus === 'string' &&
 typeof nextStatus === 'string'
 ? `${driverStatusText(previousStatus)} → ${driverStatusText(nextStatus)}`
 : undefined;
 return { fields, statusTransition };
}

type DriverTab =
 | 'overview'
 | 'cnh'
 | 'vehicles'
 | 'contracts'
 | 'finance'
 | 'tickets'
 | 'communications'
 | 'health'
 | 'files'
 | 'history';

export const DriverDetailsModal: React.FC<DriverDetailsModalProps> = ({
 isOpen,
 onClose,
 driverId,
 onSelectVehicle,
 onDriverUpdated,
 onRenewCnh,
 onEditDriver,
}) => {
 const bridge = useMemo(() => new DriverLegacyDetailsBridge(), []);
 const { settings: alertSettings, timeZone: alertTimeZone } = useDocumentAlertSettings();
 const [activeTab, setActiveTab] = useState<DriverTab>('overview');
 const [summary, setSummary] = useState<DriverLegacyDetailedSummary | null>(null);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState<string | null>(null);
 const [actionLoading, setActionLoading] = useState(false);

 const [isBlockDialogOpen, setIsBlockDialogOpen] = useState(false);
 const [blockReason, setBlockReason] = useState('');
 const [isUnblockDialogOpen, setIsUnblockDialogOpen] = useState(false);
 const [unblockReason, setUnblockReason] = useState('');

 const [isAddDocOpen, setIsAddDocOpen] = useState(false);
 const [docType, setDocType] = useState('Comprovante de Residência');
 const [docNumber, setDocNumber] = useState('');
 const [docExpDate, setDocExpDate] = useState('');
 const [docNotes, setDocNotes] = useState('');
 const [docAttachmentId, setDocAttachmentId] = useState('');
 const [driverAttachmentRefresh, setDriverAttachmentRefresh] = useState(0);
 const [showDocumentArchive, setShowDocumentArchive] = useState(false);

 const [isHealthUnlocked, setIsHealthUnlocked] = useState(false);
 const [isEditHealthOpen, setIsEditHealthOpen] = useState(false);
 const [healthProfile, setHealthProfile] = useState<DriverHealthAndEmergency>({});
 const [bloodType, setBloodType] = useState('');
 const [allergies, setAllergies] = useState('');
 const [relevantConditions, setRelevantConditions] = useState('');
 const [continuousMedications, setContinuousMedications] = useState('');
 const [controlledMedications, setControlledMedications] = useState('');
 const [emergencyContactName, setEmergencyContactName] = useState('');
 const [emergencyContactRelationship, setEmergencyContactRelationship] = useState('');
 const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
 const [emergencyNotes, setEmergencyNotes] = useState('');
 const [formTokenModalOpen, setFormTokenModalOpen] = useState(false);
 const [generatedTokenData, setGeneratedTokenData] = useState<{ publicUrl: string; whatsappUrl: string; expiresAt: string } | null>(null);
 const [generatingToken, setGeneratingToken] = useState(false);
 const [copiedLink, setCopiedLink] = useState(false);
 const [docCenterOpen, setDocCenterOpen] = useState(false);

 const [whatsappOutbox, setWhatsappOutbox] = useState<WhatsappOutboxItem[]>([]);
 const [whatsappTaskProposals, setWhatsappTaskProposals] = useState<WhatsappTaskProposal[]>([]);
 const [whatsappObservability, setWhatsappObservability] = useState<WhatsappObservabilitySummary | null>(null);
 const [whatsappWindowDays, setWhatsappWindowDays] = useState<WhatsappObservabilitySummary['windowDays']>(30);
 const [whatsappProposalFilter, setWhatsappProposalFilter] = useState<WhatsappTaskProposalFilter>('ALL');
 const [whatsappLoading, setWhatsappLoading] = useState(false);
 const [whatsappError, setWhatsappError] = useState<string | null>(null);

 const driver = summary?.driver;
 const cnhAlert = useMemo(
  () => driver
   ? evaluateDriverCnhAlert(driver.cnhExpiration, {
      redDays: alertSettings.redDays,
      yellowDays: alertSettings.yellowDays,
      timeZone: alertTimeZone,
     })
   : summary?.cnhAlert,
  [driver, summary?.cnhAlert, alertSettings.redDays, alertSettings.yellowDays, alertTimeZone]
 );
 const currentResidenceDocument = summary?.documents.find((item) => {
 const type = String(item.documentType || '').toLocaleUpperCase('pt-BR');
 return item.isCurrent && !item.isArchived && type.includes('RESID');
 });

 const [residenceAttachment, setResidenceAttachment] = useState<FileAttachment | null>(null);
 const [residencePreviewUrl, setResidencePreviewUrl] = useState<string | null>(null);
 const [residenceActionError, setResidenceActionError] = useState<string | null>(null);

 useEffect(() => {
 let cancelled = false;
 if (!currentResidenceDocument?.attachmentId) {
 setResidenceAttachment(null);
 return;
 }
 AttachmentClient.get(currentResidenceDocument.attachmentId)
 .then((att) => {
 if (!cancelled) setResidenceAttachment(att);
 })
 .catch(() => {
 if (!cancelled) setResidenceAttachment(null);
 });
 return () => { cancelled = true; };
 }, [currentResidenceDocument?.attachmentId, driverAttachmentRefresh]);

 useEffect(() => () => {
 if (residencePreviewUrl) URL.revokeObjectURL(residencePreviewUrl);
 }, [residencePreviewUrl]);

 const openResidencePreview = async () => {
 if (!currentResidenceDocument?.attachmentId) return;
 setResidenceActionError(null);
 try {
 const blob = await AttachmentClient.content(currentResidenceDocument.attachmentId);
 setResidencePreviewUrl((current) => {
 if (current) URL.revokeObjectURL(current);
 return URL.createObjectURL(blob);
 });
 } catch (err: unknown) {
 setResidenceActionError(messageForUser(err, 'Não foi possível abrir o comprovante.'));
 }
 };

 const downloadResidenceDocument = async () => {
 if (!currentResidenceDocument?.attachmentId) return;
 setResidenceActionError(null);
 try {
 const blob = await AttachmentClient.content(currentResidenceDocument.attachmentId);
 const url = URL.createObjectURL(blob);
 const anchor = document.createElement('a');
 anchor.href = url;
 anchor.download = residenceAttachment?.fileName || 'comprovante-residencia';
 document.body.appendChild(anchor);
 anchor.click();
 anchor.remove();
 URL.revokeObjectURL(url);
 } catch (err: unknown) {
 setResidenceActionError(messageForUser(err, 'Não foi possível baixar o comprovante.'));
 }
 };

 const applyHealthProfile = (health: DriverHealthAndEmergency) => {
 setHealthProfile(health);
 setBloodType(health.bloodType || '');
 setAllergies(health.allergies || '');
 setRelevantConditions(health.relevantConditions || '');
 setContinuousMedications(health.continuousMedications || '');
 setControlledMedications(health.controlledMedications || '');
 setEmergencyContactName(health.emergencyContactName || '');
 setEmergencyContactRelationship(health.emergencyContactRelationship || '');
 setEmergencyContactPhone(formatPhone(health.emergencyContactPhone || ''));
 setEmergencyNotes(health.emergencyNotes || '');
 };

 const handleGenerateFormToken = async () => {
 if (!driver) return;
 setGeneratingToken(true);
 try {
 const tokenResult = await DriverFormTokenClient.generateToken(driver.id);
 setGeneratedTokenData(tokenResult);
 setFormTokenModalOpen(true);
 } catch (err: unknown) {
 alert(messageForUser(err, 'Falha ao gerar link do formulário.'));
 } finally {
 setGeneratingToken(false);
 }
 };

 const loadData = async () => {
 if (!driverId) return;
 setLoading(true);
 setError(null);
 try {
 const coreDriver = await DriverClient.get(driverId);
 const [supplemental, documents] = await Promise.all([
 bridge.getSupplementalSummary(coreDriver),
 DocumentClient.list({
 subjectType: 'DRIVER',
 subjectId: coreDriver.id,
 currentOnly: true,
 includeArchived: false,
 }),
 ]);
 supplemental.documents = documents;
 const linkedVehicleId = coreDriver.currentVehicleId || supplemental.currentContract?.vehicleId;
 if (linkedVehicleId) {
 const vehicle = await VehicleClient.get(linkedVehicleId);
 supplemental.currentVehicle = { ...vehicle, year: vehicle.yearModel || vehicle.yearFabrication };
 }
 setSummary(supplemental);
 } catch (err: unknown) {
 setSummary(null);
 setError(messageForUser(err, 'Erro ao carregar os detalhes do motorista.'));
 } finally {
 setLoading(false);
 }
 };

 const loadWhatsappData = async () => {
 if (!driverId) return;
 setWhatsappLoading(true);
 setWhatsappError(null);
 try {
 const [outbox, taskProposals, observability] = await Promise.all([
 WhatsappClient.listForDriver(driverId),
 WhatsappClient.listTaskProposalsForDriver(driverId),
 WhatsappClient.getObservability(whatsappWindowDays),
 ]);
 setWhatsappOutbox(outbox);
 setWhatsappTaskProposals(taskProposals);
 setWhatsappObservability(observability);
 } catch (err: unknown) {
 setWhatsappError(messageForUser(err, 'Erro ao carregar as comunicações de WhatsApp.'));
 } finally {
 setWhatsappLoading(false);
 }
 };

 useEffect(() => {
 if (!isOpen || !driverId) return;
 setActiveTab('overview');
 setShowDocumentArchive(false);
 setIsHealthUnlocked(false);
 setWhatsappOutbox([]);
 setWhatsappTaskProposals([]);
 setWhatsappObservability(null);
 setWhatsappProposalFilter('ALL');
 setWhatsappError(null);
 applyHealthProfile({});
 void loadData();
 }, [isOpen, driverId]);

 useEffect(() => {
 if (!isOpen || !driverId || activeTab !== 'communications') return;
 void loadWhatsappData();
 }, [isOpen, driverId, activeTab, whatsappWindowDays]);

 const handleBlockDriver = async () => {
 if (!driverId || !blockReason.trim()) return;
 setActionLoading(true);
 try {
 await DriverClient.changeStatus(driverId, DriverStatus.BLOCKED);
 setIsBlockDialogOpen(false);
 setBlockReason('');
 await loadData();
 onDriverUpdated?.();
 } catch (err: unknown) {
 alert(messageForUser(err, 'Erro ao bloquear motorista.'));
 } finally {
 setActionLoading(false);
 }
 };

 const handleUnblockDriver = async () => {
 if (!driverId || !unblockReason.trim()) return;
 setActionLoading(true);
 try {
 await DriverClient.changeStatus(driverId, DriverStatus.ACTIVE);
 setIsUnblockDialogOpen(false);
 setUnblockReason('');
 await loadData();
 onDriverUpdated?.();
 } catch (err: unknown) {
 alert(messageForUser(err, 'Erro ao desbloquear motorista.'));
 } finally {
 setActionLoading(false);
 }
 };

 const handleUnlockHealth = async () => {
 if (!driverId) return;
 setActionLoading(true);
 try {
 const health = await DriverHealthClient.get(driverId);
 applyHealthProfile(health);
 setIsHealthUnlocked(true);
 } catch (err: unknown) {
 alert(messageForUser(err, 'Acesso negado aos dados de saúde.'));
 setIsHealthUnlocked(false);
 } finally {
 setActionLoading(false);
 }
 };

 const handleSaveHealthAndEmergency = async (event: React.FormEvent) => {
 event.preventDefault();
 if (!driverId) return;
 setActionLoading(true);
 try {
 const health = await DriverHealthClient.update(driverId, {
 bloodType,
 allergies,
 relevantConditions,
 continuousMedications,
 controlledMedications,
 emergencyContactName,
 emergencyContactRelationship,
 emergencyContactPhone: cleanPhoneDigits(emergencyContactPhone),
 emergencyNotes,
 });
 applyHealthProfile(health);
 setIsEditHealthOpen(false);
 } catch (err: unknown) {
 alert(messageForUser(err, 'Erro ao atualizar dados de saúde.'));
 } finally {
 setActionLoading(false);
 }
 };

 const handleAddDocument = async (event: React.FormEvent) => {
 event.preventDefault();
 if (!driver) return;
 setActionLoading(true);
 try {
 await DocumentClient.create({
 subjectType: 'DRIVER',
 subjectId: driver.id,
 documentType: docType,
 documentNumber: docNumber || undefined,
 expirationDate: docExpDate || undefined,
 attachmentId: docAttachmentId || undefined,
 notes: docNotes || undefined,
 });
 setIsAddDocOpen(false);
 setDocNumber('');
 setDocExpDate('');
 setDocNotes('');
 setDocAttachmentId('');
 setDriverAttachmentRefresh((value) => value + 1);
 await loadData();
 } catch (err: unknown) {
 alert(messageForUser(err, 'Erro ao adicionar documento.'));
 } finally {
 setActionLoading(false);
 }
 };

 const handleRemoveDocument = async (documentId: string) => {
 if (!confirm('Deseja arquivar este documento? O histórico será preservado.')) return;
 try {
 await DocumentClient.archive(documentId);
 await loadData();
 } catch (err: unknown) {
 alert(messageForUser(err, 'Erro ao arquivar documento.'));
 }
 };

 const handlePrepareCnhReminder = async () => {
 if (!driverId) return;
 if (!confirm('Preparar o lembrete de vencimento da CNH? O provedor está desativado e nenhuma mensagem será enviada.')) return;
 setWhatsappLoading(true);
 setWhatsappError(null);
 try {
 const result = await WhatsappClient.createCnhReminder(driverId);
 await loadWhatsappData();
 if (!result.created) {
 alert('Este mesmo lembrete já estava preparado; nenhuma duplicata foi criada.');
 }
 } catch (err: unknown) {
 setWhatsappError(messageForUser(err, 'Erro ao preparar o lembrete.'));
 setWhatsappLoading(false);
 }
 };

 const handleSendWaMeCnhReminder = async () => {
 if (!driverId) return;
 setWhatsappLoading(true);
 setWhatsappError(null);
 try {
 const res = await WhatsappClient.getWaLink('CNH_EXPIRY', driverId);
 window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer');
 } catch (err: unknown) {
 setWhatsappError(messageForUser(err, 'Erro ao gerar link de WhatsApp.'));
 } finally {
 setWhatsappLoading(false);
 }
 };

 const handleWhatsappTaskProposalReview = async (proposal: WhatsappTaskProposal, decision: 'APPROVE' | 'REJECT') => {
 const reason = window.prompt(
 decision === 'APPROVE'
 ? 'Justifique a criação da tarefa operacional:'
 : 'Justifique por que nenhuma tarefa deve ser criada:',
 );
 if (!reason?.trim() || reason.trim().length < 3) return;
 setWhatsappLoading(true);
 setWhatsappError(null);
 try {
 await WhatsappClient.reviewTaskProposal(proposal.id, decision, reason);
 await loadWhatsappData();
 } catch (err: unknown) {
 setWhatsappError(messageForUser(err, 'Erro ao revisar a proposta recebida.'));
 setWhatsappLoading(false);
 }
 };

 const getWhatsappProposalCategory = (category: WhatsappTaskProposal['replyCategory']) => ({
 PAYMENT_QUESTION: 'Dúvida de pagamento',
 DOCUMENT_QUESTION: 'Dúvida documental',
 MAINTENANCE_REPORT: 'Relato de manutenção',
 GENERAL: 'Assunto geral',
 }[category]);

 const whatsappTaskProposalCounts = createWhatsappTaskProposalCounts(whatsappTaskProposals);
 const visibleWhatsappTaskProposals = filterWhatsappTaskProposals(whatsappTaskProposals, whatsappProposalFilter);

 const getStatusBadge = (status?: DriverStatus) => {
 if (status === DriverStatus.ACTIVE) return <Badge variant="success">Ativo</Badge>;
 if (status === DriverStatus.BLOCKED) return <Badge variant="danger">Bloqueado</Badge>;
 if (status === DriverStatus.PENDING || status === DriverStatus.PENDING_DOCS) return <Badge variant="warning">Pendente</Badge>;
 return <Badge variant="neutral">{status || 'Sem Status'}</Badge>;
 };

 const contractStatusLabel = (status?: string): string => ({
 DRAFT: 'Rascunho',
 AWAITING_SIGNATURE: 'Aguardando assinatura',
 ACTIVE: 'Ativo',
 SUSPENDED: 'Suspenso',
 FINISHED: 'Finalizado',
 CLOSED: 'Encerrado',
 CANCELLED: 'Cancelado',
 ARCHIVED: 'Arquivado',
 }[String(status)] || String(status || 'Sem status'));

 const getCnhBadge = (status?: DocumentStatus) => {
 if (status === DocumentStatus.VALID) return <Badge variant="success">CNH Válida</Badge>;
 if (status === DocumentStatus.EXPIRING_SOON) return <Badge variant="warning">CNH Vencendo</Badge>;
 if (status === DocumentStatus.EXPIRED) return <Badge variant="danger">CNH Vencida</Badge>;
 return <Badge variant="neutral">Sem Info</Badge>;
 };

 if (!isOpen) return null;

 const tabs: Array<{ id: DriverTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
 { id: 'overview', label: 'Visão Geral', icon: User },
 { id: 'cnh', label: 'CNH & Documentos', icon: CreditCard },
 { id: 'vehicles', label: 'Veículos', icon: Car },
 { id: 'contracts', label: 'Contratos', icon: FileText },
 { id: 'finance', label: 'Financeiro', icon: DollarSign },
 { id: 'tickets', label: 'Multas', icon: AlertTriangle },
 { id: 'communications', label: 'Comunicações', icon: MessageSquare },
 { id: 'health', label: 'Saúde & Emergência', icon: ShieldAlert },
 { id: 'files', label: 'Arquivos', icon: FolderOpen },
 { id: 'history', label: 'Histórico', icon: Clock },
 ];

 return (
 <ModalContainer
 isOpen={isOpen}
 onClose={onClose}
 title={driver ? `Motorista — ${driver.fullName}` : 'Detalhes do Motorista'}
 maxWidth="4xl"
 >
 {loading ? (
 <div className="space-y-4 p-4">
 <Skeleton className="h-16 w-full rounded-xl" />
 <Skeleton className="h-40 w-full rounded-xl" />
 <Skeleton className="h-60 w-full rounded-xl" />
 </div>
 ) : error || !summary || !driver ? (
 <div className="p-8 text-center text-error-icon ">
 <AlertTriangle className="w-10 h-10 mx-auto mb-2" />
 <p className="font-semibold">{error || 'Motorista não encontrado.'}</p>
 </div>
 ) : (
 <div className="space-y-5">
 <div className="p-4 bg-graphite-50 dark:bg-graphite-800/40 border border-graphite-200 dark:border-graphite-800 rounded-2xl flex flex-col md:flex-row justify-between gap-4">
 <div className="flex items-center gap-3">
 <DriverProfilePhoto driverId={driver.id} driverName={driver.fullName} />
 <div>
 <div className="flex flex-wrap items-center gap-2">
 <h2 className="text-lg font-bold">{driver.fullName}</h2>
 {getStatusBadge(driver.status)}
 {getCnhBadge(cnhAlert!.status)}
 </div>
 <p className="text-xs text-graphite-500 font-mono">CPF: {driver.cpf} • CNH: {driver.cnhNumber} ({driver.cnhCategory})</p>
 </div>
 </div>
 <div className="flex flex-wrap items-center gap-2">
 {onEditDriver && (
 <Button variant="outline" id="btn-edit-driver-details" onClick={() => onEditDriver(driver)}>
 <Edit className="w-4 h-4 mr-1.5" />Editar Cadastro
 </Button>
 )}
 {driver.status === DriverStatus.BLOCKED ? (
 <Button variant="outline" onClick={() => setIsUnblockDialogOpen(true)}>
 <Unlock className="w-4 h-4 mr-1.5" />Desbloquear
 </Button>
 ) : (
 <Button variant="outline" onClick={() => setIsBlockDialogOpen(true)}>
 <Lock className="w-4 h-4 mr-1.5" />Bloquear
 </Button>
 )}
 </div>
 </div>

 {cnhAlert!.status !== DocumentStatus.VALID && (
 <div className="p-3.5 rounded-xl border bg-warning-bg border-warning-border text-xs">
 <ShieldAlert className="w-4 h-4 inline mr-2" />
 <strong>Alerta de CNH:</strong> {cnhAlert!.message}
 </div>
 )}

 <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 border-b border-graphite-200 dark:border-graphite-800 pb-3">
 {tabs.map((tab) => {
 const Icon = tab.icon;
 return (
 <button
 key={tab.id}
 onClick={() => setActiveTab(tab.id)}
 className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-3 text-xs font-semibold ${activeTab === tab.id ? 'border-success-border bg-success-bg text-success-text ' : 'border-graphite-200 text-graphite-500 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50'}`}
 >
 <Icon className="w-4 h-4" />{tab.label}
 </button>
 );
 })}
 </div>

 {activeTab === 'overview' && (
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <Card className="p-4 space-y-3">
 <h3 className="text-xs font-bold uppercase text-graphite-400">Contato & Pessoal</h3>
 <p className="text-sm flex items-center gap-2"><Phone className="w-4 h-4" />{formatPhone(driver.phone)}</p>
 <p className="text-sm flex items-center gap-2"><Mail className="w-4 h-4" />{driver.email || 'E-mail não informado'}</p>
 <p className="text-sm flex items-center gap-2"><Calendar className="w-4 h-4" />{driver.birthDate}</p>
 <p className="text-xs text-graphite-600 dark:text-graphite-300">Profissão: <strong>{driver.profession || 'Não informada'}</strong></p>
 <p className="text-xs text-graphite-600 dark:text-graphite-300">Mãe: <strong>{driver.motherName || 'Não informada'}</strong></p>
 </Card>
 <Card className="p-4 space-y-3">
 <div className="flex items-center justify-between">
 <h3 className="text-xs font-bold uppercase text-graphite-400">Endereço Estruturado</h3>
 <Button size="sm" variant="outline" onClick={handleGenerateFormToken} disabled={generatingToken}>
 <MessageSquare className="w-3.5 h-3.5 mr-1" />Pedir dados (wa.me)
 </Button>
 </div>
 <div className="text-sm flex items-start gap-2">
 <MapPin className="w-4 h-4 mt-0.5 shrink-0" />
 <div className="space-y-1">
 <div>{driver.address.street}, {driver.address.number} {driver.address.complement && `— ${driver.address.complement}`}</div>
 <div className="text-xs text-graphite-500">{driver.address.neighborhood}, {driver.address.city}/{driver.address.state} • CEP {formatCep(driver.address.zipCode)}</div>
 {driver.address.condominiumName && (
 <div className="text-xs font-medium text-graphite-700 dark:text-graphite-300">
 Condomínio: {driver.address.condominiumName} {driver.address.blockTower && `• ${driver.address.blockTower}`} {driver.address.unit && `• Apto ${driver.address.unit}`} {driver.address.floor && `• ${driver.address.floor}º andar`}
 </div>
 )}
 {driver.address.reference && (
 <div className="text-xs text-graphite-400">Ref: {driver.address.reference}</div>
 )}
 </div>
 </div>
 </Card>
 <Card className="p-4 md:col-span-2 space-y-3">
 <h3 className="text-xs font-bold uppercase text-graphite-400">Plataformas & Observações</h3>
 <div className="flex flex-wrap gap-2">{driver.appPlatforms.map((platform) => <Badge key={platform} variant="neutral">{platform}</Badge>)}</div>
 {driver.notes && <p className="text-xs text-graphite-500">{driver.notes}</p>}
 </Card>
 </div>
 )}

 {activeTab === 'cnh' && (
 <div className="space-y-3">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <div>
 <h3 className="text-sm font-semibold">Documentos essenciais do cadastro</h3>
 <p className="text-[11px] text-graphite-500">A ficha mostra somente o que é vigente e necessário. Versões antigas ficam no arquivo/histórico.</p>
 </div>
 <div className="flex flex-wrap items-center gap-2">
 <Button size="sm" variant="outline" id="btn-open-doc-center-driver" onClick={() => setDocCenterOpen(true)}>
 <FolderOpen className="w-4 h-4 mr-1" />Central de Documentos
 </Button>
 {onRenewCnh && (
 <Button size="sm" variant="primary" onClick={() => onRenewCnh(driver.id)}>
 <CreditCard className="w-4 h-4 mr-1" />Nova CNH / Renovar CNH
 </Button>
 )}
 </div>
 </div>

 <DriverCnhDocumentCard driverId={driver.id} refreshKey={driverAttachmentRefresh} />

 <div className="flex flex-col gap-3 rounded-lg border border-graphite-200 p-3 dark:border-graphite-800 sm:flex-row sm:items-center sm:justify-between">
 <div className="flex min-w-0 items-center gap-3">
 <File className="h-5 w-5 shrink-0 text-success-icon" />
 <div>
 <div className="text-sm font-semibold">Identificação cadastral</div>
 <div className="text-[11px] text-graphite-500">CPF {driver.cpf ? 'cadastrado' : 'pendente'} • RG {driver.rg ? 'cadastrado' : 'pendente'}</div>
 </div>
 </div>
 <Badge variant={driver.cpf && driver.rg ? 'success' : 'warning'}>{driver.cpf && driver.rg ? 'Conferido' : 'Completar dados'}</Badge>
 </div>

 <div className="flex flex-col gap-3 rounded-lg border border-graphite-200 p-3 dark:border-graphite-800 sm:flex-row sm:items-center sm:justify-between">
 <div className="flex min-w-0 items-center gap-3">
 <FileText className="h-5 w-5 shrink-0 text-success-icon" />
 <div className="min-w-0">
 <div className="text-sm font-semibold">Comprovante de residência</div>
 <div className="text-[11px] text-graphite-500 truncate">
 {currentResidenceDocument ? (
 <>
 {residenceAttachment?.fileName ? (
 <span className="font-medium text-graphite-700 dark:text-graphite-300">
 {residenceAttachment.fileName}
 </span>
 ) : (
 'Documento vigente registrado no servidor.'
 )}
 {currentResidenceDocument.issueDate && (
 <span> • Emissão: {new Date(`${currentResidenceDocument.issueDate}T00:00:00`).toLocaleDateString('pt-BR')}</span>
 )}
 {currentResidenceDocument.notes && (
 <span> • {currentResidenceDocument.notes}</span>
 )}
 </>
 ) : (
 'Ainda não anexado.'
 )}
 </div>
 </div>
 </div>
 <div className="flex flex-wrap items-center gap-2">
 {currentResidenceDocument?.attachmentId && (
 <>
 <Button
 size="sm"
 variant="outline"
 onClick={() => void openResidencePreview()}
 title="Visualizar comprovante de residência"
 >
 <Eye className="w-4 h-4 mr-1" />
 Ver
 </Button>
 <Button
 size="sm"
 variant="outline"
 onClick={() => void downloadResidenceDocument()}
 title="Baixar arquivo original"
 >
 <Download className="w-4 h-4 mr-1" />
 Baixar
 </Button>
 </>
 )}
 {currentResidenceDocument && (
 <Badge variant={currentResidenceDocument.complianceStatus === DocumentStatus.VALID ? 'success' : currentResidenceDocument.complianceStatus === DocumentStatus.EXPIRED ? 'danger' : 'warning'}>
 {currentResidenceDocument.complianceStatus === DocumentStatus.VALID ? 'Válido' : currentResidenceDocument.complianceStatus === DocumentStatus.EXPIRED ? 'Vencido' : 'Revisar'}
 </Badge>
 )}
 <Button size="sm" variant="outline" onClick={() => { setDocType('Comprovante de Residência'); setIsAddDocOpen(true); }}>
 <Plus className="w-4 h-4 mr-1" />{currentResidenceDocument ? 'Atualizar' : 'Anexar'}
 </Button>
 {currentResidenceDocument && (
 <Button size="sm" variant="ghost" onClick={() => handleRemoveDocument(currentResidenceDocument.id)} title="Arquivar comprovante atual">
 <Trash2 className="w-4 h-4 text-error-icon" />
 </Button>
 )}
 </div>
 </div>
 {residenceActionError && (
 <p className="text-xs text-error-icon mt-1">{residenceActionError}</p>
 )}

 <div className="rounded-lg border border-dashed border-graphite-300 p-3 dark:border-graphite-700">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <div>
 <div className="text-xs font-semibold">Arquivo e histórico</div>
 <p className="text-[10px] text-graphite-500">Arquivos antigos, substituídos e complementares permanecem preservados sem ocupar espaço na ficha.</p>
 </div>
 <Button size="sm" variant="ghost" onClick={() => setShowDocumentArchive((value) => !value)}>
 {showDocumentArchive ? 'Ocultar arquivo' : 'Ver arquivo / histórico'}
 </Button>
 </div>
 {showDocumentArchive && (
 <div className="mt-3" key={`${driver.id}-${driverAttachmentRefresh}`}>
 <AttachmentList
 entityType="Driver"
 entityId={driver.id}
 showPdfActions
 protectLatestDriverCnh
 excludeAttachmentIds={summary.documents.map((document) => document.attachmentId).filter((id): id is string => Boolean(id))}
 />
 </div>
 )}
 </div>
 </div>
 )}

 {activeTab === 'vehicles' && (
 <div className="space-y-3">
 <h3 className="text-sm font-semibold">
 {summary.currentContract?.status === 'ACTIVE' ? 'Veículo atual em locação' : 'Veículo vinculado ao contrato'}
 </h3>
 {summary.currentVehicle ? (
 <Card className="p-4 flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
 <div>
 <strong>{summary.currentVehicle.brand} {summary.currentVehicle.model} ({summary.currentVehicle.year})</strong>
 <p className="text-xs text-graphite-500">Placa {summary.currentVehicle.plate} • Renavam {summary.currentVehicle.renavam}</p>
 {summary.currentContract && (
 <p className="mt-1 text-[11px] text-graphite-500">
 Contrato {summary.currentContract.contractNumber} • {contractStatusLabel(summary.currentContract.status)}
 </p>
 )}
 </div>
 {onSelectVehicle && <Button size="sm" variant="outline" onClick={() => { onClose(); onSelectVehicle(summary.currentVehicle.id); }}><ExternalLink className="w-4 h-4 mr-1" />Ver Veículo</Button>}
 </Card>
 ) : <p className="text-xs text-graphite-400">Nenhum veículo vinculado por contrato.</p>}
 </div>
 )}

 {activeTab === 'contracts' && (
 <div className="space-y-3">
 <h3 className="text-sm font-semibold">Histórico de Contratos</h3>
 {summary.contractHistory.length === 0 ? <p className="text-xs text-graphite-400">Nenhum contrato registrado.</p> : summary.contractHistory.map((contract) => (
 <Card key={contract.id} className="p-3 flex justify-between text-xs">
 <div><strong className="font-mono block">Contrato #{contract.contractNumber || contract.id}</strong><span>{contract.startDate || '—'} → {contract.endDate || 'Em andamento'}</span></div>
 <div className="text-right"><strong className="text-success-icon block">{formatCurrencyBRL(Number(contract.rentalAmount || 0))}</strong><Badge variant={contract.status === 'ACTIVE' ? 'success' : contract.status === 'AWAITING_SIGNATURE' ? 'warning' : 'neutral'}>{contractStatusLabel(contract.status)}</Badge></div>
 </Card>
 ))}
 </div>
 )}

 {activeTab === 'finance' && (
 <div className="space-y-4">
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
 <Card className="p-3"><span className="text-xs text-graphite-400 block">Pendente</span><strong className="text-warning-icon">{formatCurrencyBRL(summary.financialSummary.totalPendingAmount)}</strong></Card>
 <Card className="p-3"><span className="text-xs text-graphite-400 block">Vencido</span><strong className="text-error-icon">{formatCurrencyBRL(summary.financialSummary.totalOverdueAmount)}</strong></Card>
 <Card className="p-3"><span className="text-xs text-graphite-400 block">Recebido</span><strong className="text-success-icon">{formatCurrencyBRL(summary.financialSummary.totalPaidAmount)}</strong></Card>
 </div>
 <h4 className="text-xs font-bold uppercase text-graphite-400">Cauções</h4>
 {summary.securityDeposits.length === 0 ? <p className="text-xs text-graphite-400">Nenhuma caução registrada.</p> : summary.securityDeposits.map((deposit) => (
 <Card key={deposit.id} className="p-3 flex justify-between text-xs"><span>Status: {SECURITY_DEPOSIT_STATUS_LABELS[String(deposit.status)]||'Não informado'}</span><strong>{formatCurrencyBRL(Number(deposit.amount || 0))}</strong></Card>
 ))}
 </div>
 )}

 {activeTab === 'tickets' && (
 <div className="space-y-3">
 <h3 className="text-sm font-semibold">Multas de Trânsito Atribuídas</h3>
 {summary.trafficTickets.length === 0 ? <p className="text-xs text-graphite-400">Nenhuma multa registrada.</p> : summary.trafficTickets.map((ticket) => (
 <Card key={ticket.id} className="p-3 flex justify-between text-xs"><div><strong className="block">{ticket.infractionCode || 'Auto s/n'} — {ticket.description}</strong><span>{ticket.infractionDate} • vence {ticket.dueDate}</span></div><strong className="text-error-icon">{formatCurrencyBRL(Number(ticket.amount || 0))}</strong></Card>
 ))}
 </div>
 )}

 {activeTab === 'communications' && (
 <div className="space-y-4">
 <div className="p-3.5 rounded-xl border bg-warning-bg border-warning-border text-xs">
 <ShieldAlert className="w-4 h-4 inline mr-2" />
 <strong>Modo econômico e seguro:</strong> o provedor está desativado. Preparar um lembrete apenas grava uma solicitação retida; não abre WhatsApp e não envia mensagem.
 </div>

 {whatsappError && (
 <div className="p-3 rounded-xl border border-error-border bg-error-bg text-error-text text-xs ">
 {whatsappError}
 </div>
 )}

 <Card className="p-4 space-y-3">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
 <div>
 <h3 className="text-sm font-bold">Observabilidade sanitizada</h3>
 <p className="text-xs text-graphite-500">Somente totais por período. Esta tela não exibe telefone ou conteúdo das mensagens e não realiza ações automaticamente.</p>
 </div>
 <Select
 label="Período"
 value={String(whatsappWindowDays)}
 onChange={(event) => {
 const parsed = Number(event.target.value);
 if (parsed === 7 || parsed === 30 || parsed === 90 || parsed === 365) {
 setWhatsappWindowDays(parsed);
 }
 }}
 >
 <option value="7">7 dias</option>
 <option value="30">30 dias</option>
 <option value="90">90 dias</option>
 <option value="365">365 dias</option>
 </Select>
 </div>
 {whatsappObservability ? (
 <>
 <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
 <Card className="p-3"><span className="block text-xs text-graphite-400">Fila de envio</span><strong>{whatsappObservability.outbox.total}</strong><p className="text-[11px] text-graphite-500">{whatsappObservability.outbox.heldProviderDisabled} retidas • {whatsappObservability.outbox.cancelled} canceladas</p></Card>
 <Card className="p-3"><span className="block text-xs text-graphite-400">Eventos</span><strong>{whatsappObservability.webhookEvents.total}</strong><p className="text-[11px] text-graphite-500">{whatsappObservability.webhookEvents.repliesReceived} respostas classificadas</p></Card>
 <Card className="p-3"><span className="block text-xs text-graphite-400">Propostas</span><strong>{whatsappObservability.taskProposals.total}</strong><p className="text-[11px] text-graphite-500">{whatsappObservability.taskProposals.pending} aguardando revisão</p></Card>
 </div>
 <p className="text-[11px] text-graphite-500">
 Janela iniciada em {new Date(whatsappObservability.windowStartAt).toLocaleString('pt-BR')}. Provedor: desativado. Mutação automática: não aplicada.
 </p>
 </>
 ) : (
 <p className="text-xs text-graphite-400">Carregando agregados sanitizados…</p>
 )}
 </Card>

 <Card className="p-4 space-y-3">
 <h3 className="text-sm font-bold">Lembrete de vencimento da CNH</h3>
 <p className="text-xs text-graphite-500">Modelo fixo, com nome e validade derivados do cadastro pelo servidor. O ERP não exige registro de consentimento para preparar a comunicação.</p>
 <div className="flex flex-wrap gap-2">
 <Button size="sm" variant="outline" disabled={whatsappLoading} onClick={handlePrepareCnhReminder}>Preparar lembrete — sem enviar</Button>
 <Button size="sm" variant="outline" className="text-success-text border-success-border hover:bg-success-bg dark:hover:bg-success-bg" disabled={whatsappLoading} onClick={handleSendWaMeCnhReminder}>
 <MessageSquare className="w-4 h-4 mr-1" /> Avisar CNH (WhatsApp)
 </Button>
 </div>
 </Card>

 <Card className="p-4 space-y-3">
 <div className="flex items-center justify-between">
 <h3 className="text-sm font-bold">Fila auditável deste motorista</h3>
 {whatsappLoading && <span className="text-xs text-graphite-400">Atualizando…</span>}
 </div>
 {whatsappOutbox.length === 0 ? (
 <p className="text-xs text-graphite-400">Nenhuma solicitação preparada.</p>
 ) : whatsappOutbox.map((item) => (
 <div key={item.id} className="p-3 border rounded-xl text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
 <div>
 <strong className="block">Vencimento de CNH — {item.templateParameters.cnhExpiration}</strong>
 <span className="text-graphite-500">{new Date(item.createdAt).toLocaleString('pt-BR')} • {item.id}</span>
 </div>
 <Badge variant={item.status === 'HELD_PROVIDER_DISABLED' ? 'warning' : 'neutral'}>
 {item.status === 'HELD_PROVIDER_DISABLED' ? 'Retida — provedor desativado' : 'Cancelada'}
 </Badge>
 </div>
 ))}
 </Card>

 <Card className="p-4 space-y-3">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
 <div>
 <h3 className="text-sm font-bold">Respostas recebidas — revisão humana</h3>
 <p className="text-xs text-graphite-500">O conteúdo bruto não é armazenado nem exibido. Aprovar cria somente uma tarefa operacional; não altera financeiro, contratos ou documentos.</p>
 </div>
 <div className="flex flex-col gap-2 sm:min-w-52">
 <Select label="Triagem" value={whatsappProposalFilter} onChange={(event) => setWhatsappProposalFilter(event.target.value as WhatsappTaskProposalFilter)}>
 <option value="ALL">Todas ({whatsappTaskProposalCounts.ALL})</option>
 <option value="PENDING">Aguardando revisão ({whatsappTaskProposalCounts.PENDING})</option>
 <option value="COMPLETED">Concluídas ({whatsappTaskProposalCounts.COMPLETED})</option>
 </Select>
 <Button size="sm" variant="outline" disabled={whatsappLoading || whatsappTaskProposalCounts.PENDING === 0} onClick={() => setWhatsappProposalFilter('PENDING')}>Priorizar pendências</Button>
 </div>
 </div>
 {whatsappLoading && <span className="text-xs text-graphite-400">Atualizando…</span>}
 {whatsappTaskProposals.length === 0 ? (
 <p className="text-xs text-graphite-400">Nenhuma proposta sanitizada para este motorista.</p>
 ) : visibleWhatsappTaskProposals.length === 0 ? (
 <div className="rounded-xl border border-dashed p-4 text-xs text-graphite-500">
 <p>Nenhuma proposta corresponde à triagem atual. As outras propostas autorizadas continuam disponíveis.</p>
 <Button size="sm" variant="outline" className="mt-2" onClick={() => setWhatsappProposalFilter('ALL')}>Mostrar todas</Button>
 </div>
 ) : visibleWhatsappTaskProposals.map((proposal) => (
 <div key={proposal.id} className="p-3 border rounded-xl text-xs space-y-2">
 <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
 <div>
 <strong className="block">{getWhatsappProposalCategory(proposal.replyCategory)}</strong>
 <span className="text-graphite-500">{new Date(proposal.createdAt).toLocaleString('pt-BR')} • {proposal.id}</span>
 </div>
 <Badge variant={proposal.status === 'PENDING' ? 'warning' : proposal.status === 'APPROVED' ? 'success' : 'neutral'}>
 {proposal.status === 'PENDING' ? 'Aguardando revisão' : proposal.status === 'APPROVED' ? 'Tarefa criada' : 'Sem tarefa'}
 </Badge>
 </div>
 {proposal.status === 'APPROVED' && proposal.taskId && (
 <p className="text-success-text ">Tarefa operacional: {proposal.taskId}</p>
 )}
 {proposal.status === 'PENDING' && (
 <div className="flex flex-wrap gap-2">
 <Button size="sm" disabled={whatsappLoading} onClick={() => handleWhatsappTaskProposalReview(proposal, 'APPROVE')}>Aprovar e criar tarefa</Button>
 <Button size="sm" variant="outline" disabled={whatsappLoading} onClick={() => handleWhatsappTaskProposalReview(proposal, 'REJECT')}>Rejeitar proposta</Button>
 </div>
 )}
 </div>
 ))}
 </Card>

 {summary.communicationLogs.length > 0 && (
 <Card className="p-4 space-y-3">
 <h3 className="text-sm font-bold">Histórico de registros anteriores</h3>
 <p className="text-xs text-graphite-500">Somente leitura. Confirmações manuais e abertura direta do WhatsApp foram desativadas nesta tela.</p>
 {summary.communicationLogs.map((log) => (
 <div key={log.id} className="p-2 border rounded-lg text-xs">
 <strong>{COMMUNICATION_TYPE_LABELS[log.type]||'Comunicação'}</strong>
 <p className="text-graphite-500">{log.message}</p>
 <span className="text-[10px]">{new Date(log.dateTime).toLocaleString('pt-BR')} • {COMMUNICATION_STATUS_LABELS[log.status]||'Status não informado'}</span>
 </div>
 ))}
 </Card>
 )}
 </div>
 )}

 {activeTab === 'health' && (
 !isHealthUnlocked ? (
 <div className="p-8 text-center border border-dashed rounded-2xl space-y-3">
 <ShieldAlert className="w-10 h-10 text-warning-icon mx-auto" />
 <h3 className="text-sm font-bold">Saúde & Emergência — acesso restrito</h3>
 <p className="text-xs text-graphite-500">O acesso é autorizado e auditado no servidor.</p>
 <Button size="sm" onClick={handleUnlockHealth} disabled={actionLoading}><Unlock className="w-4 h-4 mr-1" />Desbloquear Visualização</Button>
 </div>
 ) : (
 <div className="space-y-4">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <div className="flex items-center gap-2">
 <Button size="sm" variant="ghost" onClick={() => setIsHealthUnlocked(false)}><Lock className="w-4 h-4 mr-1" />Bloquear tela</Button>
 {healthProfile.lgpdConsentAt ? (
 <Badge variant="success">Consentimento LGPD Ativo ({healthProfile.lgpdConsentVersion || 'v1.0'})</Badge>
 ) : (
 <Badge variant="warning">Consentimento LGPD Pendente</Badge>
 )}
 </div>
 <div className="flex items-center gap-2">
 <Button size="sm" variant="outline" onClick={handleGenerateFormToken} disabled={generatingToken}>
 <MessageSquare className="w-3.5 h-3.5 mr-1" />Pedir dados (wa.me)
 </Button>
 <Button size="sm" onClick={() => setIsEditHealthOpen(true)}>Editar Informações</Button>
 </div>
 </div>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <Card className="p-4 space-y-2">
 <h4 className="text-xs font-bold uppercase"><Activity className="w-4 h-4 inline mr-1" />Ficha de Saúde</h4>
 <p><strong>Tipo sanguíneo:</strong> {healthProfile.bloodType || 'Não informado'}</p>
 <p><strong>Alergias:</strong> {healthProfile.allergies || 'Não informado'}</p>
 <p><strong>Condições:</strong> {healthProfile.relevantConditions || 'Não informado'}</p>
 <p><strong>Medicamentos contínuos:</strong> {healthProfile.continuousMedications || 'Não informado'}</p>
 <p><strong>Medicamentos controlados:</strong> {healthProfile.controlledMedications || 'Não informado'}</p>
 </Card>
 <Card className="p-4 space-y-2"><h4 className="text-xs font-bold uppercase"><Phone className="w-4 h-4 inline mr-1" />Emergência</h4><p><strong>Contato:</strong> {healthProfile.emergencyContactName || 'Não informado'}</p><p><strong>Relação:</strong> {healthProfile.emergencyContactRelationship || 'Não informado'}</p><p><strong>Telefone:</strong> {formatPhone(healthProfile.emergencyContactPhone) || 'Não informado'}</p><p><strong>Notas:</strong> {healthProfile.emergencyNotes || 'Sem observações'}</p></Card>
 </div>
 </div>
 )
 )}

 {activeTab === 'files' && <EntityFileGallery entityType="Driver" entityId={driver.id} />}

 {activeTab === 'history' && (
 <div className="space-y-3">
 <div>
 <h3 className="text-sm font-semibold">Histórico e auditoria do motorista</h3>
 <p className="text-[11px] text-graphite-500">Os eventos são registrados automaticamente no histórico. Os dados técnicos completos não aparecem nesta tela.</p>
 </div>
 {summary.historyLogs.length === 0 ? <p className="text-xs text-graphite-400">Nenhum evento de auditoria registrado.</p> : summary.historyLogs.map((log) => {
 const change = auditChangeSummary(log.previousState, log.newState);
 return (
 <Card key={log.id} className="p-3 text-xs space-y-1.5">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <strong className="text-success-icon">{AUDIT_ACTION_LABELS[String(log.action)]||'Evento'}</strong>
 <span className="text-graphite-400">{new Date(log.timestamp || log.createdAt).toLocaleString('pt-BR')}</span>
 </div>
 <p className="text-graphite-600 dark:text-graphite-300">Responsável: <strong>{log.userName || 'Usuário não identificado'}</strong></p>
 {change.fields.length > 0 && <p className="text-graphite-500">Campos alterados: {change.fields.join(', ')}</p>}
 {change.statusTransition && <p className="text-graphite-500">Transição de status: <strong>{change.statusTransition}</strong></p>}
 </Card>
 );
 })}
 </div>
 )}
 </div>
 )}

 {isAddDocOpen && (
 <ModalContainer isOpen={isAddDocOpen} onClose={() => setIsAddDocOpen(false)} title="Anexar Novo Documento" maxWidth="max-w-md">
 <form onSubmit={handleAddDocument} className="space-y-4">
 <Select label="Tipo de Documento *" value={docType} onChange={(event) => setDocType(event.target.value)} required>
 <option value="Comprovante de Residência">Comprovante de Residência</option>
 <option value="Documento Complementar">Documento Complementar</option>
 </Select>
 <Input label="Número do Documento" value={docNumber} onChange={(event) => setDocNumber(event.target.value)} />
 <DateInput label="Data de Validade" value={docExpDate} onValueChange={(isoDate) => setDocExpDate(isoDate)} shortcutsInMonths={[12, 24, 60]} />
 <FileUpload entityType="Driver" entityId={driver?.id || ''} documentType={docType} onUploadComplete={(attachment) => setDocAttachmentId(attachment.id)} />
 {docAttachmentId && <p className="text-xs text-success-icon">Arquivo enviado e vinculado ao servidor.</p>}
 <Input label="Observações" value={docNotes} onChange={(event) => setDocNotes(event.target.value)} />
 <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setIsAddDocOpen(false)}>Cancelar</Button><Button type="submit" isLoading={actionLoading}>Salvar Documento</Button></div>
 </form>
 </ModalContainer>
 )}

 {isEditHealthOpen && (
 <ModalContainer isOpen={isEditHealthOpen} onClose={() => setIsEditHealthOpen(false)} title="Editar Saúde & Emergência" maxWidth="max-w-xl">
 <form onSubmit={handleSaveHealthAndEmergency} className="space-y-4">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Input label="Tipo Sanguíneo" value={bloodType} onChange={(event) => setBloodType(event.target.value)} /><Input label="Alergias" value={allergies} onChange={(event) => setAllergies(event.target.value)} /></div>
 <Input label="Condições Médicas" value={relevantConditions} onChange={(event) => setRelevantConditions(event.target.value)} />
 <Input label="Medicamentos Contínuos" value={continuousMedications} onChange={(event) => setContinuousMedications(event.target.value)} />
 <Input label="Medicamentos Controlados" value={controlledMedications} onChange={(event) => setControlledMedications(event.target.value)} />
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Input label="Contato de Emergência *" value={emergencyContactName} onChange={(event) => setEmergencyContactName(event.target.value)} required /><Input label="Relação *" value={emergencyContactRelationship} onChange={(event) => setEmergencyContactRelationship(event.target.value)} required /></div>
 <Input label="Telefone de Emergência *" value={emergencyContactPhone} onChange={(event) => setEmergencyContactPhone(formatPhone(event.target.value))} placeholder="(15) 99742-4411" required />
 <Input label="Observações de Emergência" value={emergencyNotes} onChange={(event) => setEmergencyNotes(event.target.value)} />
 <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setIsEditHealthOpen(false)}>Cancelar</Button><Button type="submit" isLoading={actionLoading}>Salvar Informações</Button></div>
 </form>
 </ModalContainer>
 )}

 <ConfirmDialog
 isOpen={isBlockDialogOpen}
 onClose={() => setIsBlockDialogOpen(false)}
 onConfirm={handleBlockDriver}
 title="Bloquear Motorista"
 message="Ao bloquear, o motorista ficará impedido de novas operações. Informe o motivo:"
 confirmText="Confirmar Bloqueio"
 confirmVariant="danger"
 isLoading={actionLoading}
 >
 <div className="mt-3"><Input label="Motivo *" value={blockReason} onChange={(event) => setBlockReason(event.target.value)} required /></div>
 </ConfirmDialog>

 <ConfirmDialog
 isOpen={isUnblockDialogOpen}
 onClose={() => setIsUnblockDialogOpen(false)}
 onConfirm={handleUnblockDriver}
 title="Desbloquear Motorista"
 message="Deseja reativar o motorista? Informe a justificativa:"
 confirmText="Confirmar Desbloqueio"
 confirmVariant="primary"
 isLoading={actionLoading}
 >
 <div className="mt-3"><Input label="Motivo *" value={unblockReason} onChange={(event) => setUnblockReason(event.target.value)} required /></div>
 </ConfirmDialog>

 {formTokenModalOpen && generatedTokenData && (
 <ModalContainer
 isOpen={formTokenModalOpen}
 onClose={() => setFormTokenModalOpen(false)}
 title="Link Seguro de Coleta de Dados e Consentimento"
 maxWidth="max-w-md"
 >
 <div className="space-y-4">
 <div className="p-3 rounded-lg border bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200">
 <p className="font-semibold mb-1">Link com expiração de 24 horas e uso único</p>
 <p>O motorista receberá o formulário seguro com os dados da CNH protegidos em somente-leitura e poderá complementar endereço, saúde e registrar consentimento LGPD.</p>
 </div>

 <div className="space-y-1">
 <label className="text-xs font-medium text-graphite-600 dark:text-graphite-300">Link público</label>
 <div className="flex gap-2">
 <input
 type="text"
 readOnly
 value={generatedTokenData.publicUrl}
 className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-graphite-300 dark:border-graphite-700 bg-graphite-50 dark:bg-graphite-900 text-graphite-800 dark:text-graphite-200"
 />
 <Button
 size="sm"
 variant="outline"
 onClick={() => {
 navigator.clipboard.writeText(generatedTokenData.publicUrl);
 setCopiedLink(true);
 setTimeout(() => setCopiedLink(false), 2000);
 }}
 >
 {copiedLink ? <Check className="w-4 h-4 text-success-icon" /> : <Copy className="w-4 h-4" />}
 </Button>
 </div>
 </div>

 <div className="text-[11px] text-graphite-500">
 Expira em: <strong>{new Date(generatedTokenData.expiresAt).toLocaleString('pt-BR')}</strong>
 </div>

 <div className="flex justify-end gap-2 pt-2 border-t border-graphite-200 dark:border-graphite-800">
 <Button variant="outline" onClick={() => setFormTokenModalOpen(false)}>Fechar</Button>
 <Button
 variant="primary"
 onClick={() => {
 window.open(generatedTokenData.whatsappUrl, '_blank', 'noopener,noreferrer');
 }}
 >
 <MessageSquare className="w-4 h-4 mr-1.5" />Enviar via WhatsApp (wa.me)
 </Button>
 </div>
 </div>
 </ModalContainer>
 )}

 {docCenterOpen && driver && (
 <DocumentCenterModal
 isOpen={docCenterOpen}
 onClose={() => setDocCenterOpen(false)}
 perspective="DRIVER"
 entityId={driver.id}
 entityLabel={`${driver.fullName} (CPF ${driver.cpf})`}
 />
 )}

 {residencePreviewUrl && (
 <DocumentPreviewModal
 url={residencePreviewUrl}
 type={residenceAttachment?.mimeType || 'application/pdf'}
 name={residenceAttachment?.fileName || 'Comprovante de Residência'}
 onClose={() => setResidencePreviewUrl((current) => {
 if (current) URL.revokeObjectURL(current);
 return null;
 })}
 />
 )}
 </ModalContainer>
 );
};
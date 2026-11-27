import { messageForUser } from '../../api/apiErrorPresentation';
import React, { useState, useRef } from 'react';
import { UploadCloud, AlertCircle, X, FileText } from 'lucide-react';
import { AttachmentClient, type AttachmentUploadInput } from '../../api/attachmentClient';

interface FileUploadProps {
 entityType: string;
 entityId: string;
 documentType: string;
 onUploadComplete?: (attachment: any) => void;
 maxSizeMB?: number;
 allowedTypes?: string[];
 multiple?: boolean;
}

const SERVER_ENTITY_TYPES = new Set([
 'Vehicle',
 'Driver',
 'VehicleDocumentIntake',
 'Contract',
 'HealthAndEmergency',
 'TrafficTicket',
 'MaintenanceWorkOrder',
 'VehicleInspection',
 'Insurance',
 'Tracker',
]);

export const CANONICAL_VEHICLE_DOCUMENT_TYPES = [
 ['CRLV', 'CRLV (Documento de rodagem)'],
 ['VISTORIA', 'Vistoria (Transferência / Regularização)'],
 ['VISTORIA_CAUTELAR', 'Vistoria Cautelar'],
 ['CHECKLIST', 'Checklist / Check-in (Fotos e Vídeos)'],
 ['NOTA_FISCAL_ENTRADA', 'Nota Fiscal de Entrada (Compra)'],
 ['NOTA_FISCAL_SAIDA', 'Nota Fiscal de Saída (Venda)'],
 ['ATPV', 'ATPV (Recibo do carro)'],
 ['RASTREADOR', 'Rastreador (GPS / Comodato)'],
 ['APOLICE_SEGURO', 'Apólice de Seguro'],
 ['NOTA_FISCAL_PECAS', 'Nota Fiscal de Peças'],
 ['NOTA_FISCAL_SERVICO', 'Nota Fiscal de Serviço'],
 ['OUTROS', 'Outros documentos do veículo'],
] as const;

export const VEHICLE_DOCUMENT_TYPES = [
 ...CANONICAL_VEHICLE_DOCUMENT_TYPES,
 ['CRV', 'CRV'],
 ['ATPV_E', 'ATPV-e'],
 ['IPVA', 'IPVA'],
 ['DPVAT_SPVAT', 'DPVAT / SPVAT'],
 ['INSURANCE_POLICY', 'Seguro / Apólice'],
 ['INSPECTION_REPORT', 'Vistoria / Laudo'],
 ['PURCHASE_INVOICE', 'Nota fiscal / Compra'],
 ['FINANCING', 'Financiamento'],
 ['VEHICLE_DOCUMENT', 'Outro documento'],
] as const;

export function FileUpload({
 entityType,
 entityId,
 documentType,
 onUploadComplete,
 maxSizeMB = 10,
 allowedTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
 multiple = false,
}: FileUploadProps) {
 const [isDragging, setIsDragging] = useState(false);
 const [isUploading, setIsUploading] = useState(false);
 const [error, setError] = useState<string | null>(null);
 const [selectedVehicleDocumentType, setSelectedVehicleDocumentType] = useState('CRLV');
 const fileInputRef = useRef<HTMLInputElement>(null);
 const isVehicleDocument = entityType === 'Vehicle' && documentType === 'VEHICLE_DOCUMENT';
 const effectiveDocumentType = isVehicleDocument ? selectedVehicleDocumentType : documentType;
 const isChecklist = effectiveDocumentType === 'CHECKLIST';
 const effectiveAllowedTypes = isChecklist
 ? Array.from(new Set([...allowedTypes, 'video/mp4', 'video/webm', 'video/quicktime']))
 : allowedTypes;
 const effectiveMaxSizeMB = isChecklist ? Math.max(maxSizeMB, 50) : maxSizeMB;

 const resolvedMimeType = (file: File): string => {
 const browserType = file.type.trim().toLowerCase();
 if (effectiveAllowedTypes.includes(browserType)) return browserType;

 const lowerName = file.name.trim().toLowerCase();
 const browserReportedGenericPdf = browserType === '' || browserType === 'application/octet-stream'
 || browserType === 'application/x-pdf' || browserType === 'application/acrobat';
 if (effectiveAllowedTypes.includes('application/pdf') && browserReportedGenericPdf && lowerName.endsWith('.pdf')) {
 return 'application/pdf';
 }

 return browserType;
 };

 const validateFile = (file: File, mimeType: string): void => {
 if (!SERVER_ENTITY_TYPES.has(entityType)) {
 throw new Error(`Anexos para ${entityType} ainda não foram migrados para o servidor.`);
 }
 if (!effectiveAllowedTypes.includes(mimeType)) {
 if (effectiveAllowedTypes.length === 1 && effectiveAllowedTypes[0] === 'application/pdf') {
 throw new Error(`O arquivo selecionado não foi reconhecido como PDF: ${file.name}`);
 }
 throw new Error(`Tipo não permitido: ${file.name}`);
 }
 if (file.size <= 0) throw new Error(`Arquivo vazio: ${file.name}`);
 if (file.size > effectiveMaxSizeMB * 1024 * 1024) throw new Error(`Arquivo excede ${effectiveMaxSizeMB}MB: ${file.name}`);
 };

 const handleUpload = async (files: FileList | null) => {
 if (!files || files.length === 0) return;
 setIsUploading(true);
 setError(null);
 try {
 const filesArray = Array.from(files);
 const toProcess = multiple ? filesArray : [filesArray[0]];
 for (const file of toProcess) {
 const mimeType = resolvedMimeType(file);
 validateFile(file, mimeType);
 const attachment = await AttachmentClient.upload({
 entityType: entityType as AttachmentUploadInput['entityType'],
 entityId,
 documentType: effectiveDocumentType,
 fileName: file.name,
 mimeType,
 content: file,
 description: isVehicleDocument
 ? `Documento do veículo: ${VEHICLE_DOCUMENT_TYPES.find(([value]) => value === effectiveDocumentType)?.[1] || effectiveDocumentType}`
 : undefined,
 });
 onUploadComplete?.(attachment);
 }
 } catch (err: unknown) {
 setError(messageForUser(err, 'Erro no upload.'));
 } finally {
 setIsUploading(false);
 setIsDragging(false);
 if (fileInputRef.current) fileInputRef.current.value = '';
 }
 };

 return (
 <div className="w-full space-y-3">
 {isVehicleDocument && (
 <div className="rounded-lg border bg-graphite-50 p-3 dark:bg-graphite-900/40">
 <label className="mb-1.5 block text-xs font-semibold text-graphite-700 dark:text-graphite-200">
 Tipo de documento do veículo
 </label>
 <select
 value={selectedVehicleDocumentType}
 onChange={(event) => setSelectedVehicleDocumentType(event.target.value)}
 disabled={isUploading}
 className="w-full rounded-lg border border-graphite-300 bg-white px-3 py-2.5 text-sm dark:border-graphite-700 dark:bg-graphite-900"
 >
 {VEHICLE_DOCUMENT_TYPES.map(([value, label]) => (
 <option key={value} value={value}>{label}</option>
 ))}
 </select>
 <p className="mt-1.5 text-[11px] text-graphite-500">
 Escolha CRLV, ATPV-e, IPVA, DPVAT/SPVAT, seguro ou outro tipo antes de anexar.
 </p>
 </div>
 )}

 <div
 className={`border-2 border-dashed rounded-lg p-6 flex flex-col items-center justify-center transition-colors cursor-pointer
 ${isDragging ? 'border-primary bg-primary/5' : 'border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800'}
 ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}
 onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
 onDragLeave={() => setIsDragging(false)}
 onDrop={(event) => { event.preventDefault(); void handleUpload(event.dataTransfer.files); }}
 onClick={() => fileInputRef.current?.click()}
 >
 <UploadCloud className={`h-10 w-10 mb-3 ${isDragging ? 'text-primary' : 'text-gray-400'}`} />
 <p className="text-sm text-gray-700 dark:text-gray-300 mb-1 text-center font-semibold">
 {isUploading ? 'Enviando documento...' : 'Clique aqui para selecionar o documento'}
 </p>
 <p className="text-xs text-gray-500 dark:text-gray-400 text-center mb-3">
 ou arraste o arquivo para esta área
 </p>
 {!isUploading && (
 <span className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-graphite-300 bg-white px-4 py-2 text-sm font-semibold text-graphite-700 dark:border-graphite-600 dark:bg-graphite-900 dark:text-graphite-200">
 <FileText className="h-4 w-4" /> Selecionar arquivo
 </span>
 )}
 <p className="mt-3 text-[11px] text-gray-500 dark:text-gray-400 text-center">
 PDF, JPG, PNG ou WebP · até {maxSizeMB} MB
 </p>
 <input
 type="file"
 ref={fileInputRef}
 className="hidden"
 onChange={(event) => void handleUpload(event.target.files)}
 accept={allowedTypes.join(',')}
 multiple={multiple}
 />
 </div>

 {error && (
 <div className="mt-3 text-sm text-error-icon bg-error-bg p-3 rounded-md flex items-start gap-2">
 <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
 <span className="flex-1">{error}</span>
 <button type="button" onClick={() => setError(null)} className="text-error-icon hover:text-error-text" aria-label="Fechar erro">
 <X className="h-4 w-4" />
 </button>
 </div>
 )}
 </div>
 );
}

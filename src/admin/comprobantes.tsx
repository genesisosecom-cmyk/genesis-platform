// Comprobantes de pago del panel de clientes: van al bucket "receipts", bajo pagos/<cliente>/…
import { supabase } from '../lib/supabase';
import { MAX_FILE_MB, safeName, tooBig } from '../content/files';
import { RECEIPTS_BUCKET, openReceipt } from '../crm/api';
import { Field } from './ui';

export { openReceipt };
export const ACEPTA_COMPROBANTE = 'image/*,application/pdf';

/** Sube el comprobante y devuelve la ruta para guardar en el pago. */
export async function subirComprobante(clientId: string, file: File) {
  if (tooBig(file)) throw new Error(`El comprobante supera los ${MAX_FILE_MB} MB.`);
  const path = `pagos/${clientId}/${crypto.randomUUID()}/${safeName(file.name)}`;
  const { error } = await supabase.storage.from(RECEIPTS_BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(`No se pudo subir el comprobante: ${error.message}`);
  return path;
}
/** Si el pago no se pudo guardar, el archivo no queda suelto. */
export const soltarComprobante = (path: string) => supabase.storage.from(RECEIPTS_BUCKET).remove([path]).then(() => undefined, () => undefined);

/** El campo para elegir el comprobante. Obligatorio: sin archivo no se registra el pago. */
export function CampoComprobante({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  return (
    <Field label="Comprobante (obligatorio)" full>
      <input className="field" type="file" accept={ACEPTA_COMPROBANTE} required onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
      <span className="cell-sub">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : `Foto o PDF de la transferencia o del recibo, hasta ${MAX_FILE_MB} MB.`}</span>
    </Field>
  );
}

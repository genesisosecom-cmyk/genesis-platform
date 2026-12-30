import { useState } from 'react';
import { useAsync } from '../../lib/useAsync';
import { Modal } from '../ui';
import type { ContentPiece } from '../../funnels/api';
import { deleteInfo, isLong, removePiece, type DeleteInfo } from '../../funnels/pipeline';
import { postTitle, type SocialPost } from '../../funnels/social';

const n = (k: number, uno: string, varios: string) => `${k} ${k === 1 ? uno : varios}`;
const unir = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** Lo que tiene cargado y se va con la pieza. */
function seBorra(i: DeleteInfo) {
  return [
    i.trial && 'el video, la descripción y los mensajes',
    i.concepto && 'el concepto',
    i.titulos && n(i.titulos, 'título', 'títulos'),
    i.miniaturas && n(i.miniaturas, 'miniatura', 'miniaturas'),
    i.guion && 'el guion',
    i.preparacion && 'la preproducción y la edición',
    i.competencia && 'el resultado de la competencia',
    i.lecturas && n(i.lecturas, 'lectura de métricas', 'lecturas de métricas'),
  ].filter((x): x is string => Boolean(x));
}

/** Confirmación para eliminar una pieza de contenido. Dice qué se borra y qué queda antes de hacerlo. */
export default function EliminarPieza({ piece, pieces, post, onClose, onDeleted }: {
  piece: ContentPiece;
  pieces: ContentPiece[];
  post: SocialPost | null;
  onClose: () => void;
  onDeleted: (aviso: string) => void;
}) {
  const info = useAsync(() => deleteInfo(piece.id), [piece.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idea = piece.status === 'idea';
  const que = idea ? 'idea' : isLong(piece.format) ? 'video' : 'pieza';
  const este = que === 'video' ? 'este video' : `esta ${que}`;
  const variantes = pieces.filter((p) => p.variant_of === piece.id).length;

  const borrar = async () => {
    setBusy(true);
    setError(null);
    try {
      const { restos } = await removePiece(piece.id);
      const listo = que === 'video' ? 'Video eliminado.' : `${que === 'idea' ? 'Idea' : 'Pieza'} eliminada.`;
      onDeleted(restos ? `${listo} Quedó algún archivo sin borrar: no se ve en ningún lado.` : listo);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const i = info.data;
  const borra = i ? seBorra(i) : [];
  const queda = i ? [
    post && `La publicación "${postTitle(post).slice(0, 60)}" y sus métricas, en Métricas.`,
    i.leads && `${n(i.leads, 'lead que llegó', 'leads que llegaron')} por ${este}, pero sin saber de dónde ${i.leads === 1 ? 'vino' : 'vinieron'}.`,
    variantes && `${n(variantes, 'variante', 'variantes')} de prueba, sin su pieza base.`,
    i.drive && 'Los archivos de Google Drive.',
    piece.task_id && 'Su tarea, en Tareas.',
  ].filter((x): x is string => Boolean(x)) : [];

  return (
    <Modal title={`¿Eliminar ${este}?`} onClose={onClose} locked={busy}>
      <div className="pdel">
        <p className="pdel__title">{piece.title}</p>
        {info.loading && <p className="muted" role="status">Mirando qué tiene cargado…</p>}
        {i?.subiendo ? <p className="pdel__text">Se está subiendo a Instagram. Esperá a que termine y después la eliminás.</p> : i && (i.programada ? (
          <p className="pdel__text">Está programada para publicarse sola con Zernio. Cancelá primero la publicación desde Poppy Genesis y después la eliminás acá.</p>
        ) : (
          <>
            {i.trial && piece.status === 'programado' && <p className="pdel__text">Está en la cola para salir: si la eliminás, no sale.</p>}
            <p className="pdel__text">
              {borra.length > 0 && <>Se borra todo lo que tiene cargado: {unir(borra)}. </>}
              No se puede deshacer, y también deja de verse en Poppy Genesis.
            </p>
            {queda.length > 0 && <div className="pdel__queda"><strong>No se borra</strong><ul>{queda.map((q) => <li key={q}>{q}</li>)}</ul></div>}
          </>
        ))}
        {(error || info.error) && <p className="state--error" role="alert">{error ?? info.error}</p>}
      </div>
      <div className="pdel__foot">
        <button type="button" className="btn btn--ghost" autoFocus disabled={busy} onClick={onClose}>{i?.programada || i?.subiendo ? 'Entendido' : 'Cancelar'}</button>
        {!i?.programada && !i?.subiendo && <button type="button" className="btn pdel__go" disabled={busy || !i} onClick={() => void borrar()}>{busy ? 'Eliminando…' : 'Eliminar'}</button>}
      </div>
    </Modal>
  );
}

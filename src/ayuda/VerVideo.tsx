import { useState } from 'react';
import VideoPlayer from '../components/VideoPlayer';
import { videoDe } from './videos';

/** "Ver cómo se hace": abre el tutorial ahí mismo. Si el video todavía no está cargado, no muestra nada. */
export default function VerVideo({ id, titulo = 'Ver cómo se hace' }: { id: string; titulo?: string }) {
  const [abierto, setAbierto] = useState(false);
  const url = videoDe(id);
  if (!url) return null;
  return (
    <div className="ver-video">
      <button type="button" className="ver-video__btn" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
        {abierto ? 'Cerrar el video' : titulo}
      </button>
      {abierto && <VideoPlayer url={url} title={titulo} />}
    </div>
  );
}

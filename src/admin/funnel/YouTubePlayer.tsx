/** El reproductor oficial de YouTube. Necesita que viaje el origen de la página: sin eso responde con el error 153. */
export default function YouTubePlayer({ code, title }: { code: string; title: string }) {
  return (
    <iframe
      src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(code)}?rel=0&playsinline=1`}
      title={title}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowFullScreen
    />
  );
}

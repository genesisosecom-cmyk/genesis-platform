/**
 * Lee el reporte de participantes de Zoom (CSV, en español o en inglés) y lo agrupa por persona:
 * Zoom repite a quien entra y sale, así que se suma el tiempo de cada entrada (con tope en lo que
 * duró la reunión) y se cuenta cuántas veces entró.
 */

export interface ZoomMeta {
  topic: string | null;
  meeting_id: string | null;
  host_email: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_min: number | null;
  file_name: string;
  rows_in_file: number;
}

export interface ZoomPerson {
  email: string;
  name: string;
  minutes: number;
  joins: number;
  first_join: string | null;
  last_leave: string | null;
}

export interface ZoomReport {
  meta: ZoomMeta;
  people: ZoomPerson[];
  /** Filas sin email (no se pueden cruzar con nadie). */
  withoutEmail: string[];
}

/** CSV con comillas, comas y saltos de línea dentro de los campos. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (h: string) => h.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Índice de la columna (la última si se repite, como «Duración (minutos)» del participante). */
function col(headers: string[], names: string[], { last = false } = {}) {
  const hs = headers.map(norm);
  const wanted = names.map(norm);
  const idx = hs.map((h, i) => (wanted.includes(h) ? i : -1)).filter((i) => i >= 0);
  return idx.length ? (last ? idx[idx.length - 1] : idx[0]) : -1;
}

/**
 * «15/12/2026 05:31:34 PM» (o «12/15/2026 …» en inglés) en hora de Argentina → ISO.
 * Si el primer número pasa de 12 es el día; si no, manda el idioma del archivo.
 */
export function parseZoomDate(v: string | undefined, dayFirst: boolean): string | null {
  if (!v) return null;
  const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?$/);
  if (!m) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  let [a, b] = [Number(m[1]), Number(m[2])];
  let day = dayFirst ? a : b;
  let month = dayFirst ? b : a;
  if (a > 12) { day = a; month = b; } else if (b > 12) { day = b; month = a; }
  let h = Number(m[4]);
  const ap = m[7]?.replace(/[^apAP]/g, '').toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = `${m[3]}-${pad(month)}-${pad(day)}T${pad(h)}:${m[5]}:${m[6] ?? '00'}-03:00`;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function readZoomReport(text: string, fileName: string): ZoomReport {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('El archivo está vacío.');
  const headers = rows[0];
  const english = headers.some((h) => /email|join time|topic/i.test(h)) && !headers.some((h) => /correo/i.test(h));

  const iName = col(headers, ['Nombre (nombre original)', 'Nombre', 'Name (original name)', 'Name (Original Name)', 'Name']);
  const iEmail = col(headers, ['Correo electrónico', 'Correo electronico del usuario', 'User Email', 'Email']);
  const iJoin = col(headers, ['Hora de entrada', 'Join Time', 'Join time']);
  const iLeave = col(headers, ['Hora de salida', 'Leave Time', 'Leave time']);
  const iDur = col(headers, ['Duración (minutos)', 'Duration (minutes)', 'Time in Session (minutes)'], { last: true });
  if (iEmail < 0 || iDur < 0) throw new Error('No parece el reporte de participantes de Zoom: falta la columna del correo o de la duración.');

  const iTopic = col(headers, ['Tema', 'Topic']);
  const iId = col(headers, ['ID', 'Meeting ID', 'Webinar ID']);
  const iHost = col(headers, ['Correo electrónico del anfitrión', 'Host Email', 'Host email']);
  const iStart = col(headers, ['Hora de inicio', 'Start Time', 'Actual Start Time']);
  const iEnd = col(headers, ['Hora de finalización', 'End Time']);
  const iMeetingDur = col(headers, ['Duración (minutos)', 'Duration (minutes)']);
  const hasMeetingDur = iMeetingDur >= 0 && iMeetingDur !== iDur;

  const body = rows.slice(1).filter((r) => r.length > iEmail);
  const first = body[0] ?? [];
  const dayFirst = !english;
  const meetingDur = hasMeetingDur ? Number(first[iMeetingDur]) || null : null;
  const meta: ZoomMeta = {
    topic: iTopic >= 0 ? first[iTopic]?.trim() || null : null,
    meeting_id: iId >= 0 ? first[iId]?.trim() || null : null,
    host_email: iHost >= 0 ? first[iHost]?.trim().toLowerCase() || null : null,
    started_at: iStart >= 0 ? parseZoomDate(first[iStart], dayFirst) : null,
    ended_at: iEnd >= 0 ? parseZoomDate(first[iEnd], dayFirst) : null,
    duration_min: meetingDur,
    file_name: fileName,
    rows_in_file: body.length,
  };

  const by = new Map<string, ZoomPerson>();
  const withoutEmail: string[] = [];
  for (const r of body) {
    const email = (r[iEmail] ?? '').trim().toLowerCase();
    const name = (iName >= 0 ? r[iName] : '')?.trim().replace(/\s*\((host|anfitri[oó]n)\)\s*$/i, '') ?? '';
    if (!email || !email.includes('@')) {
      if (name) withoutEmail.push(name);
      continue;
    }
    const mins = Number(r[iDur]) || 0;
    const join = iJoin >= 0 ? parseZoomDate(r[iJoin], dayFirst) : null;
    const leave = iLeave >= 0 ? parseZoomDate(r[iLeave], dayFirst) : null;
    const p = by.get(email);
    if (!p) {
      by.set(email, { email, name, minutes: mins, joins: 1, first_join: join, last_leave: leave });
    } else {
      p.minutes += mins;
      p.joins += 1;
      if (join && (!p.first_join || join < p.first_join)) p.first_join = join;
      if (leave && (!p.last_leave || leave > p.last_leave)) p.last_leave = leave;
      if (!p.name && name) p.name = name;
    }
  }
  const people = [...by.values()].map((p) => ({ ...p, minutes: meetingDur ? Math.min(p.minutes, meetingDur) : p.minutes }));
  if (!people.length) throw new Error('No encontré participantes con email en el archivo.');
  return { meta, people, withoutEmail: [...new Set(withoutEmail)] };
}

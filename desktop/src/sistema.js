// El sistema de la compu, para saber en el admin con qué se usa la app: "windows 10.0.22631", "mac 15.1". Nada más.
import os from 'node:os';

export function sistema() {
  if (process.platform === 'win32') return `windows ${os.release()}`;
  if (process.platform === 'darwin') return `mac ${process.getSystemVersion?.() ?? os.release()}`;
  return `${process.platform} ${os.release()}`.slice(0, 40);
}

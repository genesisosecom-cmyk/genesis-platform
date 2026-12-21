// electron-builder (win.signtoolOptions.sign): firma cada .exe con el certificado de SSL.com en la nube
// (eSigner), sin token USB. Lo usa la acción app-escritorio.yml solo cuando están los secretos de SSL.com
// y no los de Azure Artifact Signing.
//
// Necesita:
//   CODESIGNTOOL_DIR       carpeta donde está CodeSignTool.bat (la acción lo baja de ssl.com)
//   SSLCOM_USERNAME, SSLCOM_PASSWORD, SSLCOM_CREDENTIAL_ID, SSLCOM_TOTP_SECRET
//
// electron-builder llama a esta función una vez por algoritmo (sha1 y sha256). eSigner firma con sha256,
// así que la vuelta de sha1 no hace nada.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function firmar(configuration) {
  if (configuration.hash !== 'sha256') return;
  const archivo = configuration.path;
  const dir = process.env.CODESIGNTOOL_DIR;
  const faltan = ['SSLCOM_USERNAME', 'SSLCOM_PASSWORD', 'SSLCOM_CREDENTIAL_ID', 'SSLCOM_TOTP_SECRET'].filter((k) => !process.env[k]);
  if (!dir || faltan.length) {
    throw new Error(`Falta configurar la firma de SSL.com: ${[!dir && 'CODESIGNTOOL_DIR', ...faltan].filter(Boolean).join(', ')}`);
  }
  console.log(`  • firmando con SSL.com eSigner: ${path.basename(archivo)}`);
  try {
    execFileSync(
      'cmd.exe',
      [
        '/c',
        'CodeSignTool.bat',
        'sign',
        `-input_file_path=${archivo}`,
        `-username=${process.env.SSLCOM_USERNAME}`,
        `-password=${process.env.SSLCOM_PASSWORD}`,
        `-credential_id=${process.env.SSLCOM_CREDENTIAL_ID}`,
        `-totp_secret=${process.env.SSLCOM_TOTP_SECRET}`,
        '-override=true',
      ],
      // Sin eco de la salida: CodeSignTool puede repetir los parámetros.
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (e) {
    const salida = `${e.stdout || ''}${e.stderr || ''}`
      .replaceAll(process.env.SSLCOM_PASSWORD, '***')
      .replaceAll(process.env.SSLCOM_TOTP_SECRET, '***');
    throw new Error(`SSL.com no pudo firmar ${path.basename(archivo)}:\n${salida.slice(-2000)}`);
  }
};

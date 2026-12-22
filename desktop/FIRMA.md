# Firma de la app de escritorio (Windows y Mac)

La acción `.github/workflows/app-escritorio.yml` firma la app sola cuando encuentra los secretos de abajo.
Si faltan, la arma y la publica sin firmar, igual que antes. Los secretos se cargan en GitHub:
**Settings → Secrets and variables → Actions → New repository secret**.

## Windows

Sin la Microsoft Store, ningún certificado saca el aviso de SmartScreen desde el primer día: firmar hace que
Windows muestre a Genesis como editor y que el aviso desaparezca a medida que la app junta instalaciones.
Hay que firmar **siempre con la misma identidad** (el mismo nombre legal): si cambia, la reputación arranca
de cero y las actualizaciones automáticas, que comprueban el editor, pueden fallar.

### Opción 1: Azure Artifact Signing (USD 9,99 por mes)

Lo hace el dueño de la LLC, con los papeles de la empresa.

1. Crear una cuenta de Azure con una suscripción paga (pay-as-you-go). Las gratuitas o de prueba no sirven.
2. En **Subscriptions → (la suscripción) → Resource providers**, registrar `Microsoft.CodeSigning`.
3. Crear una **Artifact Signing Account** (plan Basic) en una región de EE. UU., por ejemplo East US.
4. Darse el rol **Artifact Signing Identity Verifier** en esa cuenta.
5. **Identity validations → Organization → New identity → Public**, con el nombre legal de la LLC, su web,
   un mail del dominio de la empresa (primario y secundario), el número de la empresa (EIN), la dirección y el
   nombre de quien la representa tal como figura en su documento. Pueden pedir el certificado de formación de la
   LLC y la factura del dominio. Microsoft dice que tarda de 1 a 30 días hábiles. La guía de hoy no menciona
   antigüedad mínima, pero un aviso del portal de 2025 hablaba de 3 años: puede que la rechacen por ser nueva.
6. Cuando esté aprobada: **Certificate profiles → Create → Public Trust**, con la identidad validada.
7. **Microsoft Entra ID → App registrations → New registration** (por ejemplo "genesis-firma-github"), crear un
   **client secret** y darle a esa app el rol **Artifact Signing Certificate Profile Signer** en la cuenta.

Secretos para GitHub:

| Secreto | Qué es |
| --- | --- |
| `AZURE_TENANT_ID` | Directory (tenant) ID de la app registrada |
| `AZURE_CLIENT_ID` | Application (client) ID de la app registrada |
| `AZURE_CLIENT_SECRET` | El client secret |
| `AZURE_SIGN_ENDPOINT` | El de la región, por ejemplo `https://eus.codesigning.azure.net` |
| `AZURE_SIGN_ACCOUNT` | Nombre de la Artifact Signing Account |
| `AZURE_SIGN_PROFILE` | Nombre del certificate profile |
| `WIN_PUBLISHER_NAME` | El nombre legal de la LLC, exactamente como sale en el certificado |

### Opción 2: SSL.com OV + eSigner (USD 129 por año + USD 180 por año)

Por si Azure rechaza a la LLC. Certificado **OV Code Signing** a nombre de la LLC (validación de 3 a 5 días
hábiles con los papeles de la empresa) y el plan **eSigner** para firmar en la nube desde GitHub, sin token USB.
El plan básico trae 240 firmas por año y cada versión usa unas cuantas, así que solo se firma el canal "alumnos".
Para firmar también la versión de prueba, crear la variable del repo `FIRMA_EN_PRUEBA` = `si`.

| Secreto | Qué es |
| --- | --- |
| `SSLCOM_USERNAME` | Usuario de SSL.com |
| `SSLCOM_PASSWORD` | Contraseña de SSL.com (mejor sin `&`, `^`, `%` ni `"`, porque pasa por `cmd`) |
| `SSLCOM_CREDENTIAL_ID` | El credential ID del certificado en eSigner |
| `SSLCOM_TOTP_SECRET` | El secreto TOTP de eSigner (el código que se muestra al activar la firma automática) |
| `WIN_PUBLISHER_NAME` | El nombre legal de la LLC, exactamente como sale en el certificado |

Si están los secretos de Azure, se usa Azure; si no, SSL.com.

## Mac

Con la firma Developer ID y la notarización, la app se abre sin el bloqueo de Gatekeeper desde el primer día.
La actualización automática en Mac también necesita la app firmada. La versión de Mac se arma solo si la
variable del repo `APP_MAC` es `si` (o a mano: Actions → App de escritorio → Run workflow → "Armar también la
versión de Mac"). Sale universal (Apple Silicon e Intel), como `.dmg` para la landing y `.zip` para la
actualización.

1. **Apple Developer Program como persona** (USD 99 por año), lo más rápido: Manu se inscribe con su Apple ID
   como **Individual / Sole Proprietor**, con su nombre legal y su propia tarjeta. No pide D-U-N-S y Apple aprueba
   en 1 o 2 días. La app aparece firmada por Manu Dominguez en vez de Genesis.
2. **Como organización** (opcional, más adelante): pide el D-U-N-S de la LLC (gratis; Dun & Bradstreet tarda hasta
   5 días hábiles y Apple hasta 2 más en verlo), una web pública del dominio de la empresa y un mail de ese dominio.
   Apple permite pedir que una cuenta individual pase a organización.
3. **Certificado Developer ID Application** (solo lo puede crear el Account Holder). Sin Mac, desde **Git Bash**
   en Windows (trae `openssl`), en una carpeta nueva:
   ```sh
   MSYS_NO_PATHCONV=1 openssl req -new -newkey rsa:2048 -nodes -keyout developerid.key -out developerid.csr \
     -subj "/emailAddress=MAIL_DEL_APPLE_ID/CN=Genesis/C=US"
   ```
   (`MSYS_NO_PATHCONV=1` evita que Git Bash convierta el `/emailAddress=…` en una ruta de Windows.)
   Subir `developerid.csr` en Certificates → + → Developer ID Application (G2 Sub-CA), bajar el `.cer` y armar el
   `.p12` (con 3DES, que es lo que lee el llavero de macOS; el cifrado por defecto de OpenSSL 3 puede fallar):
   ```sh
   openssl x509 -inform DER -in developerID_application.cer -out developerid.pem
   openssl pkcs12 -export -inkey developerid.key -in developerid.pem -out developerid.p12 \
     -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
   base64 -w 0 developerid.p12 > developerid.p12.txt   # esto va en MAC_CSC_LINK
   ```
   `developerid.key` es la clave privada: no se manda a nadie.
4. **Clave de App Store Connect** para notarizar: Users and Access → Integrations → App Store Connect API →
   Team Keys → +, con acceso Developer. Bajar el `.p8` (se baja una sola vez) y anotar el Key ID y el Issuer ID.

| Secreto | Qué es |
| --- | --- |
| `MAC_CSC_LINK` | El `.p12` en base64 |
| `MAC_CSC_KEY_PASSWORD` | La contraseña que se le puso al `.p12` |
| `APPLE_API_KEY` | El contenido del `.p8`, entero |
| `APPLE_API_KEY_ID` | Key ID |
| `APPLE_API_ISSUER` | Issuer ID |

## Probar sin publicar

Actions → App de escritorio → Run workflow, elegir la rama y "Subir a R2" = `no`: arma todo (y firma, si están
los secretos) sin tocar lo que bajan los alumnos. Los pasos "Revisar la firma" muestran a nombre de quién quedó.

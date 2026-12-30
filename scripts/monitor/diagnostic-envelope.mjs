import {createPublicKey,randomBytes,createCipheriv,publicEncrypt,constants} from 'node:crypto';

// Only encrypted diagnostics may leave the private monitor database.
// The corresponding private key is never sent to the runner.
export function encryptDiagnostics(report, publicKeyBase64) {
  const publicKey=createPublicKey({key:Buffer.from(publicKeyBase64,'base64'),format:'der',type:'spki'});
  if(publicKey.asymmetricKeyType!=='rsa' || publicKey.asymmetricKeyDetails.modulusLength<3072)
    throw new Error('Diagnostic recipient key must be RSA 3072 or stronger.');
  const key=randomBytes(32),iv=randomBytes(12);
  try {
    const cipher=createCipheriv('aes-256-gcm',key,iv);
    const ciphertext=Buffer.concat([cipher.update(JSON.stringify(report),'utf8'),cipher.final()]);
    return {version:1,algorithm:'RSA-OAEP-SHA256+A256GCM',
      wrappedKey:publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64'),
      iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
  } finally {key.fill(0);}
}

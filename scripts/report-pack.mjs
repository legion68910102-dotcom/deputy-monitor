import {createECDH,createHash,createCipheriv,randomBytes} from 'node:crypto';
import {gzipSync} from 'node:zlib';
export function pack(publicPoint,data){
 const sender=createECDH('prime256v1');
 const peer=sender.generateKeys();
 const key=createHash('sha256').update(sender.computeSecret(publicPoint)).digest();
 const iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',key,iv);
 const body=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(data))).toString('base64'),'utf8'),cipher.final()]);
 return Buffer.concat([publicPoint,peer,iv,cipher.getAuthTag(),body]);
}
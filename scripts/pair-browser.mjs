import {createPublicKey,publicEncrypt,createHash} from 'node:crypto';
import {writeFileSync,mkdirSync} from 'node:fs';
export function bind(code,key){
 const der=Buffer.from(code,'base64url');
 const publicKey=createPublicKey({key:der,format:'der',type:'spki'});
 if(key.length!==32||publicKey.asymmetricKeyType!=='rsa'||publicKey.asymmetricKeyDetails.modulusLength!==3072||publicKey.asymmetricKeyDetails.publicExponent!==65537n||!publicKey.export({format:'der',type:'spki'}).equals(der))throw Error('Invalid device');
 return {id:createHash('sha256').update(der).digest('hex').slice(0,24),wrapped:publicEncrypt({key:publicKey,oaepHash:'sha256'},key).toString('base64')};
}
if(process.argv[2]==='approve'){
 try{
  const {id,wrapped}=bind(process.env.DEVICE_CODE,Buffer.from(JSON.parse(process.env.VK_USER_SESSION).view,'base64url'));
  mkdirSync('paired',{recursive:true});
  writeFileSync('paired/'+id+'.json',JSON.stringify({wrapped}));
 }catch{console.error('Не удалось подключить устройство. Проверьте код и сессию VK ID.');process.exit(1)}
}
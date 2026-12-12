import crypto from "node:crypto";

const key=()=>crypto.createHash("sha256").update(process.env.ADMIN_SESSION_SECRET||"").digest();

export function sealSecret(value){
 if(!value)return null;
 const iv=crypto.randomBytes(12);
 const cipher=crypto.createCipheriv("aes-256-gcm",key(),iv);
 const encrypted=Buffer.concat([cipher.update(String(value),"utf8"),cipher.final()]);
 return [iv.toString("base64"),cipher.getAuthTag().toString("base64"),encrypted.toString("base64")].join(".");
}

export function openSecret(value){
 if(!value)return "";
 const [iv,tag,data]=String(value).split(".");
 if(!iv||!tag||!data)throw new Error("Некорректный формат зашифрованного секрета");
 const decipher=crypto.createDecipheriv("aes-256-gcm",key(),Buffer.from(iv,"base64"));
 decipher.setAuthTag(Buffer.from(tag,"base64"));
 return Buffer.concat([decipher.update(Buffer.from(data,"base64")),decipher.final()]).toString("utf8");
}

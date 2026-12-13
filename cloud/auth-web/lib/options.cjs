// NextAuth v4 configuration; trusted server callbacks only. Never return the Cloud token in session().
const GoogleProvider=require("next-auth/providers/google").default;
const CredentialsProvider=require("next-auth/providers/credentials").default;
function createCloudAuthOptions({bridge,googleClientId,googleClientSecret,secret}){
 if(typeof secret!=="string"||Buffer.byteLength(secret)<32||!googleClientId||!googleClientSecret||!bridge)throw Error("Explicit NextAuth configuration required");
 return {
  secret,debug:false,useSecureCookies:true,session:{strategy:"jwt",maxAge:900},theme:{colorScheme:"dark",brandColor:"#1a5e8c",buttonText:"#ffffff"},jwt:{maxAge:900},
  pages:{signIn:"/login"},
  providers:[
   GoogleProvider({clientId:googleClientId,clientSecret:googleClientSecret,checks:["pkce","state","nonce"],authorization:{params:{prompt:"select_account"}}}),
   CredentialsProvider({name:"Hospital staff",credentials:{hospital:{label:"Hospital code",type:"text"},staffId:{label:"Staff ID",type:"text"},password:{label:"Password",type:"password"}},async authorize(credentials){return bridge.staff(credentials);}})
  ],
  callbacks:{
   async signIn({account,profile,user}){if(account?.provider==="google")return bridge.googleAllowed(account,profile);return account?.provider==="credentials"&&typeof user?.cloudAccessToken==="string";},
   async jwt({token,account,profile,user},invite=null){
    if(account){const result=account.provider==="google"?await bridge.google(account,profile,invite):account.provider==="credentials"?user:null;
     if(!result||typeof result.cloudAccessToken!=="string"||!Number.isInteger(result.cloudExpiresAt))throw Error("Cloud sign-in rejected");
     return {sub:result.id,cloudAccessToken:result.cloudAccessToken,cloudExpiresAt:result.cloudExpiresAt,method:result.method};
    }
    if(!token.cloudExpiresAt||token.cloudExpiresAt<=Math.floor(Date.now()/1000))return {cloudExpiresAt:0};
    return token;
   },
   async session({session,token}){return {expires:session.expires,authenticated:typeof token.cloudAccessToken==="string"&&token.cloudExpiresAt>Math.floor(Date.now()/1000),method:token.method||null};},
   async redirect({url,baseUrl}){try{const destination=new URL(url,baseUrl);return destination.origin===new URL(baseUrl).origin?destination.href:baseUrl;}catch{return baseUrl;}}
  },
  events:{async signOut({token}){if(typeof token?.cloudAccessToken==="string"&&token.cloudExpiresAt>Math.floor(Date.now()/1000))await bridge.logout(token.cloudAccessToken);}}
 };
}
module.exports={createCloudAuthOptions};

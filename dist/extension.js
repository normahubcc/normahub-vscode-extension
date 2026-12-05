"use strict";var W=Object.create;var h=Object.defineProperty;var j=Object.getOwnPropertyDescriptor;var q=Object.getOwnPropertyNames;var G=Object.getPrototypeOf,Y=Object.prototype.hasOwnProperty;var J=(t,e)=>{for(var n in e)h(t,n,{get:e[n],enumerable:!0})},I=(t,e,n,s)=>{if(e&&typeof e=="object"||typeof e=="function")for(let a of q(e))!Y.call(t,a)&&a!==n&&h(t,a,{get:()=>e[a],enumerable:!(s=j(e,a))||s.enumerable});return t};var w=(t,e,n)=>(n=t!=null?W(G(t)):{},I(e||!t||!t.__esModule?h(n,"default",{value:t,enumerable:!0}):n,t)),V=t=>I(h({},"__esModule",{value:!0}),t);var oe={};J(oe,{activate:()=>Z});module.exports=V(oe);var o=w(require("vscode")),y=w(require("https")),M=w(require("fs")),P=w(require("path"));var m="https://api.normahub.cc/v1",v="claude-sonnet-5-5",b="deepseek-v4.1-flash";function $(t){let e=(t||"").trim();return e?e.replace(/\/+$/,""):m}function C(t){return`${$(t)}/chat/completions`}function O(t){return`${$(t)}/models`}function L(t){let e=(t.secret||"").trim();return e||((t.env||{}).NORMAHUB_API_KEY||"").trim()}function U(t){let e=(t||"").trim();return e?e.length<=12?"\u2022\u2022\u2022\u2022":`${e.slice(0,8)}...${e.slice(-4)}`:"\u041A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D"}function x(t){return typeof t=="number"&&t>=200&&t<300}function k(t,e){let n=(e||"").trim();if(n)try{let s=JSON.parse(e),a=s?.error?.message??s?.message??(typeof s?.error=="string"?s.error:void 0);typeof a=="string"&&a.trim()&&(n=a.trim())}catch{}return n.length>500&&(n=`${n.slice(0,500)}\u2026`),n?`HTTP ${t}: ${n}`:`HTTP ${t}`}function E(t){let e=typeof t.latencyMs=="number"?t.latencyMs:0;if(t.error)return{ok:!1,latencyMs:e,error:t.error,message:`\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u0441\u0432\u044F\u0437\u0438 \u0441\u043E \u0448\u043B\u044E\u0437\u043E\u043C: ${t.error}`};if(!x(t.statusCode)){let n=`\u0428\u043B\u044E\u0437 \u043E\u0442\u0432\u0435\u0442\u0438\u043B HTTP ${t.statusCode}`;return{ok:!1,latencyMs:e,error:n,message:`\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u0441\u0432\u044F\u0437\u0438 \u0441\u043E \u0448\u043B\u044E\u0437\u043E\u043C: ${n}`}}return{ok:!0,latencyMs:e,message:`\u0428\u043B\u044E\u0437 NormaHub \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041F\u0438\u043D\u0433: ${e} \u043C\u0441 (\u041F\u0440\u044F\u043C\u043E\u0439 \u043A\u0430\u043D\u0430\u043B \u0420\u0424, \u0431\u0435\u0437 VPN).`}}function D(t){let e=t?.choices?.[0]?.message?.content;return typeof e=="string"&&e.trim()?e:"\u041E\u0442\u0432\u0435\u0442 \u043F\u0443\u0441\u0442"}function Q(t){try{return JSON.parse(t)}catch{return}}function F(t){let e="",n=s=>{let a=s.trim();if(!a||!a.startsWith("data:"))return;let r=a.slice(5).trimStart();if(!r||r==="[DONE]")return;let l=Q(r);if(!l)return;let c=l.choices?.[0]?.delta?.content;typeof c=="string"&&c.length>0&&t(c)};return{push(s){e+=s;let a=e.indexOf(`
`);for(;a!==-1;){let r=e.slice(0,a).replace(/\r$/,"");e=e.slice(a+1),n(r),a=e.indexOf(`
`)}},flush(){e.trim()&&n(e),e=""}}}var X="nr_hub_YOUR_API_KEY";function N(t){let e=(t.baseUrl||"").trim()||m,n=(t.model||"").trim()||v,s=(t.fastModel||"").trim()||b,a=t.keyPlaceholder||X,r=[];r.push({path:".cursorrules",isExample:!1,content:`# NormaHub AI Gateway Configuration
# Direct connection in CIS/Russia without VPN

OPENAI_BASE_URL="${e}"
OPENAI_API_KEY="${a}"

[Preferences]
preferred_coding_model = "${n}"
fast_autocomplete_model = "${s}"
`}),r.push({path:".cursor/rules/normahub.mdc",isExample:!1,content:`---
description: NormaHub direct gateway routing
globs: *
---

Always use standard OpenAI-compatible endpoints with Base URL: ${e}
Preferred models:
- Primary: ${n}
- Fast Autocomplete: ${s}
`}),r.push({path:".aider.conf.yml",isExample:!1,content:`openai-api-base: ${e}
openai-api-key: ${a}
model: openai/${n}
editor-model: openai/${s}
stream: true
cache-prompts: true
`}),r.push({path:".windsurfrules",isExample:!1,content:`# NormaHub AI Configuration for Windsurf Cascade
Base URL: ${e}
Model: ${n}
Fast Model: ${s}
`}),r.push({path:".clinerules",isExample:!1,content:`# Cline Rules
Provider: OpenAI-compatible
Base URL: ${e}
Model: ${n}
`});let l={customModes:[{slug:"normahub-architect",name:"NormaHub Architect",roleDefinition:`Senior Architect powered by ${n} via ${e}`,groups:["read","edit","command"]}]};return r.push({path:"cline_custom_modes.json",isExample:!1,content:`${JSON.stringify(l,null,2)}
`}),r.push({path:".env.normahub.example",isExample:!0,content:`# \u041F\u0440\u044F\u043C\u043E\u0439 \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u0444\u043B\u0430\u0433\u043C\u0430\u043D\u0441\u043A\u0438\u043C \u043C\u043E\u0434\u0435\u043B\u044F\u043C \u0431\u0435\u0437 VPN: https://normahub.cc
OPENAI_BASE_URL="${e}"
OPENAI_API_KEY="${a}"
DEFAULT_MODEL="${n}"
FAST_MODEL="${s}"
`}),r}var T="normahub.apiKey",f;function Z(t){f=o.window.createStatusBarItem(o.StatusBarAlignment.Right,100),f.command="normahub.switchModel",f.tooltip="NormaHub: \u043A\u043B\u0438\u043A\u043D\u0438\u0442\u0435 \u0434\u043B\u044F \u0432\u044B\u0431\u043E\u0440\u0430 \u043C\u043E\u0434\u0435\u043B\u0438 \u0438\u043B\u0438 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438",_(),f.show(),t.subscriptions.push(f);let e=new B(t);t.subscriptions.push(o.window.registerWebviewViewProvider("normahub.controlView",e)),t.subscriptions.push(o.commands.registerCommand("normahub.configureProject",()=>K(t)),o.commands.registerCommand("normahub.switchModel",()=>ee()),o.commands.registerCommand("normahub.testPing",()=>H()),o.commands.registerCommand("normahub.openBilling",()=>{o.env.openExternal(o.Uri.parse("https://normahub.cc"))}),o.commands.registerCommand("normahub.explainSelection",()=>R(t,"explain")),o.commands.registerCommand("normahub.generateTests",()=>R(t,"test")))}function _(){let n=o.workspace.getConfiguration("normahub").get("defaultModel",v).replace("claude-","").replace("-flash","");f.text=`$(hubot) NormaHub: ${n}`}async function A(t){let e=await t.secrets.get(T);return L({secret:e,env:process.env})}async function ee(){let t=[{label:"claude-sonnet-5-5",description:"Claude Sonnet 5.5",detail:"\u041E\u043F\u0442\u0438\u043C\u0430\u043B\u044C\u043D\u043E \u0434\u043B\u044F \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u0438\u044F \u043A\u043E\u0434\u0430, \u0430\u0440\u0445\u0438\u0442\u0435\u043A\u0442\u0443\u0440\u044B \u0438 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u0433\u043E \u0434\u0438\u0437\u0430\u0439\u043D\u0430"},{label:"gpt-6-astra",description:"GPT-6 Astra",detail:"\u0424\u043B\u0430\u0433\u043C\u0430\u043D \u0440\u0430\u0441\u0441\u0443\u0436\u0434\u0435\u043D\u0438\u0439, \u0441\u043B\u043E\u0436\u043D\u044B\u0445 \u0430\u043B\u0433\u043E\u0440\u0438\u0442\u043C\u043E\u0432 \u0438 \u043C\u0430\u0442\u0435\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u043E\u0439 \u043B\u043E\u0433\u0438\u043A\u0438"},{label:"deepseek-v4.1-flash",description:"DeepSeek v4.1 Flash",detail:"\u0412\u044B\u0441\u043E\u043A\u0430\u044F \u0441\u043A\u043E\u0440\u043E\u0441\u0442\u044C \u043E\u0442\u043A\u043B\u0438\u043A\u0430 \u0438 \u044D\u043A\u043E\u043D\u043E\u043C\u0438\u0447\u043D\u044B\u0439 \u0430\u0432\u0442\u043E\u043A\u043E\u043C\u043F\u043B\u0438\u0442"},{label:"claude-opus-5",description:"Claude Opus 5",detail:"\u0413\u043B\u0443\u0431\u043E\u043A\u0438\u0439 \u0441\u043A\u0432\u043E\u0437\u043D\u043E\u0439 \u0430\u0443\u0434\u0438\u0442 \u0431\u043E\u043B\u044C\u0448\u0438\u0445 \u043A\u043E\u0434\u043E\u0432\u044B\u0445 \u0431\u0430\u0437"}],e=await o.window.showQuickPick(t,{placeHolder:"\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0430\u043A\u0442\u0438\u0432\u043D\u0443\u044E \u043C\u043E\u0434\u0435\u043B\u044C \u0434\u043B\u044F \u0440\u0430\u0431\u043E\u0442\u044B \u0432 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0435"});e&&(await o.workspace.getConfiguration("normahub").update("defaultModel",e.label,o.ConfigurationTarget.Global),o.window.showInformationMessage(`\u0410\u043A\u0442\u0438\u0432\u043D\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C: ${e.label}`),_())}async function K(t){let e=o.workspace.workspaceFolders;if(!e||e.length===0)return o.window.showWarningMessage("\u0414\u043B\u044F \u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u0438 \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u0440\u0430\u0431\u043E\u0447\u0443\u044E \u043F\u0430\u043F\u043A\u0443 \u043F\u0440\u043E\u0435\u043A\u0442\u0430."),[];let n=e[0].uri.fsPath,s=o.workspace.getConfiguration("normahub"),a=s.get("baseUrl",m),r=s.get("defaultModel",v),l=s.get("fastModel",b),c=N({baseUrl:a,model:r,fastModel:l}),i=[];for(let d of c){let p=P.join(n,d.path);M.mkdirSync(P.dirname(p),{recursive:!0}),M.writeFileSync(p,d.content,"utf-8"),i.push(d.path)}return o.window.showInformationMessage(`\u0421\u043E\u0437\u0434\u0430\u043D\u043E ${i.length} \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0445 \u0444\u0430\u0439\u043B\u043E\u0432. API-\u043A\u043B\u044E\u0447 \u0432 \u0444\u0430\u0439\u043B\u044B \u043D\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D: \u0432\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0435\u0433\u043E \u0432\u0440\u0443\u0447\u043D\u0443\u044E \u0432 \u043F\u043E\u043B\u044F OPENAI_API_KEY / openai-api-key.`),i}function H(t){let n=o.workspace.getConfiguration("normahub").get("baseUrl",m),s=O(n),a=Date.now(),r=!1,l=i=>{r||(r=!0,t?i.ok?t(i.latencyMs):t(-1,i.error||i.message):i.ok?o.window.showInformationMessage(i.message):o.window.showErrorMessage(i.message))},c=y.get(s,i=>{let d=Date.now()-a;i.resume(),l(E({latencyMs:d,statusCode:i.statusCode}))});c.on("error",i=>{l(E({error:i.message}))}),c.setTimeout(5e3,()=>{c.destroy(),l(E({error:"\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u044F (5\u0441)"}))})}async function R(t,e){let n=o.window.activeTextEditor;if(!n){o.window.showWarningMessage("\u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u0444\u0430\u0439\u043B \u0441 \u043A\u043E\u0434\u043E\u043C \u0438 \u0432\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0444\u0440\u0430\u0433\u043C\u0435\u043D\u0442.");return}let s=n.document.getText(n.selection);if(!s.trim()){o.window.showWarningMessage("\u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0443\u0447\u0430\u0441\u0442\u043E\u043A \u043A\u043E\u0434\u0430 \u0434\u043B\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0432 \u043C\u043E\u0434\u0435\u043B\u044C.");return}let a=await A(t);if(!a){o.window.showErrorMessage("API-\u043A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D. \u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043B\u044E\u0447 \u0432 \u0431\u043E\u043A\u043E\u0432\u043E\u0439 \u043F\u0430\u043D\u0435\u043B\u0438 NormaHub.");return}let r=o.workspace.getConfiguration("normahub"),l=r.get("baseUrl",m),c=r.get("defaultModel",v),i=e==="explain"?`\u041F\u0440\u043E\u0432\u0435\u0434\u0438 \u0438\u043D\u0436\u0435\u043D\u0435\u0440\u043D\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0433\u043E \u0444\u0440\u0430\u0433\u043C\u0435\u043D\u0442\u0430 \u043A\u043E\u0434\u0430. \u0423\u043A\u0430\u0436\u0438 \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u0435, \u043F\u043E\u0442\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u044B\u0435 \u0440\u0438\u0441\u043A\u0438, \u0433\u0440\u0430\u043D\u0438\u0447\u043D\u044B\u0435 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u0438 \u0441\u043F\u043E\u0441\u043E\u0431\u044B \u043E\u043F\u0442\u0438\u043C\u0438\u0437\u0430\u0446\u0438\u0438:

\`\`\`
${s}
\`\`\``:`\u041D\u0430\u043F\u0438\u0448\u0438 \u0438\u0441\u0447\u0435\u0440\u043F\u044B\u0432\u0430\u044E\u0449\u0438\u0439 \u043D\u0430\u0431\u043E\u0440 unit-\u0442\u0435\u0441\u0442\u043E\u0432 \u0434\u043B\u044F \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0433\u043E \u043A\u043E\u0434\u0430 (\u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 pytest \u0434\u043B\u044F Python \u0438\u043B\u0438 vitest/jest \u0434\u043B\u044F TS/JS). \u041F\u043E\u043A\u0440\u043E\u0439 \u0433\u0440\u0430\u043D\u0438\u0447\u043D\u044B\u0435 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u0438 \u043D\u0435\u0433\u0430\u0442\u0438\u0432\u043D\u044B\u0435 \u0441\u0446\u0435\u043D\u0430\u0440\u0438\u0438:

\`\`\`
${s}
\`\`\``;await o.window.withProgress({location:o.ProgressLocation.Notification,title:e==="explain"?`NormaHub: \u0410\u043D\u0430\u043B\u0438\u0437 \u043A\u043E\u0434\u0430 (${c})...`:`NormaHub: \u0413\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F \u0442\u0435\u0441\u0442\u043E\u0432 (${c})...`,cancellable:!1},async()=>{try{let d=await te(l,a,c,i),p=await o.workspace.openTextDocument({content:d,language:"markdown"});await o.window.showTextDocument(p,{viewColumn:o.ViewColumn.Beside})}catch(d){o.window.showErrorMessage(`\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F \u0437\u0430\u043F\u0440\u043E\u0441\u0430: ${d.message}`)}})}function te(t,e,n,s){return new Promise((a,r)=>{let l=new URL(C(t)),c=JSON.stringify({model:n,messages:[{role:"user",content:s}],temperature:.2}),i=y.request(l,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${e}`,"Content-Length":Buffer.byteLength(c)},timeout:3e4},d=>{let p="";d.on("data",u=>{p+=u}),d.on("end",()=>{if(x(d.statusCode))try{let u=JSON.parse(p);a(D(u))}catch(u){r(new Error(`\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u0430\u0440\u0441\u0438\u043D\u0433\u0430 \u043E\u0442\u0432\u0435\u0442\u0430: ${u.message}`))}else r(new Error(k(d.statusCode||0,p)))})});i.on("error",d=>r(d)),i.on("timeout",()=>{i.destroy(),r(new Error("\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u0437\u0430\u043F\u0440\u043E\u0441\u0430 \u043A \u0448\u043B\u044E\u0437\u0443 (30\u0441)"))}),i.write(c),i.end()})}var B=class{constructor(e){this._context=e}async resolveWebviewView(e,n,s){this._view=e,e.webview.options={enableScripts:!0,localResourceRoots:[this._context.extensionUri]};let a=async()=>{let r=await A(this._context);e.webview.html=this._getHtmlForWebview(r)};await a(),e.webview.onDidReceiveMessage(async r=>{switch(r.type){case"saveKey":r.value?(await this._context.secrets.store(T,r.value.trim()),o.window.showInformationMessage("API-\u043A\u043B\u044E\u0447 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D \u0432 \u0437\u0430\u0449\u0438\u0449\u0435\u043D\u043D\u043E\u043C \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 (SecretStorage).")):(await this._context.secrets.delete(T),o.window.showInformationMessage("API-\u043A\u043B\u044E\u0447 \u0443\u0434\u0430\u043B\u0435\u043D.")),await a();break;case"changeModel":await o.workspace.getConfiguration("normahub").update("defaultModel",r.value,o.ConfigurationTarget.Global),_(),await a();break;case"configureProject":let c=await K(this._context);e.webview.postMessage({type:"configDone",files:c});break;case"testPing":H((i,d)=>{e.webview.postMessage({type:"pingResult",latency:i,error:d})});break;case"openBilling":o.env.openExternal(o.Uri.parse("https://normahub.cc"));break;case"runPlayground":await this._handlePlaygroundRequest(r.prompt,r.model);break}})}async _handlePlaygroundRequest(e,n){if(!this._view)return;let s=await A(this._context);if(!s){this._view.webview.postMessage({type:"playgroundError",error:"API-\u043A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D. \u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043B\u044E\u0447 \u0432\u043E \u0432\u043A\u043B\u0430\u0434\u043A\u0435 \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430."});return}let r=o.workspace.getConfiguration("normahub").get("baseUrl",m),l=Date.now(),c=0;try{let i=new URL(C(r)),d=JSON.stringify({model:n||b,messages:[{role:"user",content:e}],stream:!0}),p=y.request(i,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${s}`,"Content-Length":Buffer.byteLength(d)},timeout:25e3},u=>{if(!x(u.statusCode)){let g="";u.on("data",z=>{g+=z}),u.on("end",()=>{this._view?.webview.postMessage({type:"playgroundError",error:k(u.statusCode||0,g)})});return}let S=F(g=>{c||(c=Date.now()-l,this._view?.webview.postMessage({type:"playgroundTtft",ttft:c})),this._view?.webview.postMessage({type:"playgroundChunk",text:g})});u.setEncoding("utf8"),u.on("data",g=>S.push(g)),u.on("end",()=>{S.flush();let g=Date.now()-l;this._view?.webview.postMessage({type:"playgroundDone",totalTime:g,ttft:c||g})})});p.on("error",u=>{this._view?.webview.postMessage({type:"playgroundError",error:u.message})}),p.write(d),p.end()}catch(i){this._view.webview.postMessage({type:"playgroundError",error:i.message})}}_getHtmlForWebview(e){let n=o.workspace.getConfiguration("normahub"),s=n.get("defaultModel",v),a=n.get("baseUrl",m);return`<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>NormaHub Gateway</title>
    <style>
        :root {
            --nh-accent: #2563eb;
            --nh-success: #16a34a;
            --nh-danger: #dc2626;
            --nh-surface: var(--vscode-editor-background);
            --nh-border: var(--vscode-widget-border, #333333);
        }
        body {
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size);
            color: var(--vscode-foreground);
            background-color: var(--vscode-sideBar-background);
            padding: 10px;
            margin: 0;
            line-height: 1.4;
        }
        .header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            border-bottom: 1px solid var(--nh-border);
            padding-bottom: 8px;
            margin-bottom: 10px;
        }
        .title {
            font-weight: 600;
            font-size: 12px;
            letter-spacing: 0.5px;
            text-transform: uppercase;
        }
        .badge {
            font-size: 10px;
            color: #4ade80;
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .tabs {
            display: flex;
            border-bottom: 1px solid var(--nh-border);
            margin-bottom: 10px;
            gap: 4px;
        }
        .tab {
            font-size: 11px;
            padding: 4px 8px;
            cursor: pointer;
            border-bottom: 2px solid transparent;
            color: var(--vscode-descriptionForeground);
            user-select: none;
        }
        .tab.active {
            color: var(--vscode-foreground);
            border-bottom-color: var(--vscode-activityBar-activeBorder, #007acc);
            font-weight: 600;
        }
        .tab-panel {
            display: none;
        }
        .tab-panel.active {
            display: block;
        }
        .card {
            background-color: var(--nh-surface);
            border: 1px solid var(--nh-border);
            border-radius: 4px;
            padding: 10px;
            margin-bottom: 10px;
        }
        .card-title {
            font-size: 11px;
            font-weight: 600;
            color: var(--vscode-descriptionForeground);
            text-transform: uppercase;
            margin-bottom: 6px;
        }
        input[type="text"], input[type="password"], select, textarea {
            width: 100%;
            box-sizing: border-box;
            background-color: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border, #444);
            padding: 5px 8px;
            border-radius: 2px;
            font-size: 12px;
            outline: none;
            font-family: inherit;
        }
        textarea {
            resize: vertical;
            min-height: 50px;
            font-family: var(--vscode-editor-font-family, monospace);
        }
        button {
            background-color: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            padding: 6px 10px;
            border-radius: 2px;
            cursor: pointer;
            font-size: 12px;
            width: 100%;
            margin-top: 6px;
            font-weight: 500;
        }
        button:hover {
            background-color: var(--vscode-button-hoverBackground);
        }
        button.secondary {
            background-color: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
        }
        button.secondary:hover {
            background-color: var(--vscode-button-secondaryHoverBackground);
        }
        .code-output {
            background-color: var(--vscode-editor-background);
            border: 1px solid var(--nh-border);
            border-radius: 2px;
            padding: 8px;
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 11px;
            white-space: pre-wrap;
            max-height: 180px;
            overflow-y: auto;
            margin-top: 6px;
        }
        .metric-row {
            display: flex;
            justify-content: space-between;
            font-size: 11px;
            color: var(--vscode-descriptionForeground);
            margin-top: 4px;
        }
    </style>
</head>
<body>
    <div class="header">
        <div class="title">NormaHub AI Gateway</div>
        <div class="badge" id="netStatus">\u25CF \u041F\u0440\u044F\u043C\u043E\u0439 \u043A\u0430\u043D\u0430\u043B RU</div>
    </div>

    <div class="tabs">
        <div class="tab active" data-tab="configTab">\u041F\u0440\u043E\u0435\u043A\u0442</div>
        <div class="tab" data-tab="playgroundTab">\u041F\u043B\u0435\u0439\u0433\u0440\u0430\u0443\u043D\u0434</div>
        <div class="tab" data-tab="diagTab">\u0428\u043B\u044E\u0437</div>
    </div>

    <!-- TAB 1: CONFIGURATION -->
    <div class="tab-panel active" id="configTab">
        <div class="card">
            <div class="card-title">\u0410\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u044F</div>
            <div style="font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 4px;">
                \u041A\u043B\u044E\u0447: <code>${U(e)}</code>
            </div>
            <input type="password" id="apiKeyInput" placeholder="nr_hub_..." />
            <button id="saveKeyBtn">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0432 SecretStorage</button>
            <button class="secondary" id="billingBtn">\u041F\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0431\u0430\u043B\u0430\u043D\u0441 (\u0421\u0411\u041F)</button>
        </div>

        <div class="card">
            <div class="card-title">\u0410\u043A\u0442\u0438\u0432\u043D\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C</div>
            <select id="modelSelect">
                <option value="claude-sonnet-5-5" ${s==="claude-sonnet-5-5"?"selected":""}>Claude Sonnet 5.5 (\u041A\u043E\u0434 / \u0410\u0440\u0445\u0438\u0442\u0435\u043A\u0442\u0443\u0440\u0430)</option>
                <option value="gpt-6-astra" ${s==="gpt-6-astra"?"selected":""}>GPT-6 Astra (\u0421\u043B\u043E\u0436\u043D\u0430\u044F \u043B\u043E\u0433\u0438\u043A\u0430)</option>
                <option value="deepseek-v4.1-flash" ${s==="deepseek-v4.1-flash"?"selected":""}>DeepSeek v4.1 Flash (\u0410\u0432\u0442\u043E\u043A\u043E\u043C\u043F\u043B\u0438\u0442)</option>
                <option value="claude-opus-5" ${s==="claude-opus-5"?"selected":""}>Claude Opus 5 (\u0420\u0435\u0444\u0430\u043A\u0442\u043E\u0440\u0438\u043D\u0433)</option>
            </select>
        </div>

        <div class="card">
            <div class="card-title">\u041A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u044F \u043F\u0440\u043E\u0435\u043A\u0442\u0430 \u0432 1 \u043A\u043B\u0438\u043A</div>
            <div style="font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 6px;">
                \u0413\u0435\u043D\u0435\u0440\u0438\u0440\u0443\u0435\u0442 \u0444\u0430\u0439\u043B\u044B \u0434\u043B\u044F Cursor (.cursorrules, .cursor/rules), Windsurf, Aider \u0438 Cline.
            </div>
            <button id="configProjBtn">\u0421\u0433\u0435\u043D\u0435\u0440\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043A\u043E\u043D\u0444\u0438\u0433\u0438</button>
            <div id="configStatus" style="font-size: 11px; color: #4ade80; margin-top: 4px;"></div>
        </div>
    </div>

    <!-- TAB 2: PLAYGROUND -->
    <div class="tab-panel" id="playgroundTab">
        <div class="card">
            <div class="card-title">\u0422\u0435\u0441\u0442\u043E\u0432\u044B\u0439 \u0437\u0430\u043F\u0440\u043E\u0441 \u043A \u0448\u043B\u044E\u0437\u0443</div>
            <textarea id="promptInput" placeholder="\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043F\u0440\u043E\u043C\u043F\u0442 \u0434\u043B\u044F \u0442\u0435\u0441\u0442\u0430 (\u043D\u0430\u043F\u0440\u0438\u043C\u0435\u0440: \u041D\u0430\u043F\u0438\u0448\u0438 quicksort \u043D\u0430 Python \u0441 \u0442\u0438\u043F\u0430\u043C\u0438)..."></textarea>
            <select id="playgroundModel" style="margin-top: 6px;">
                <option value="deepseek-v4.1-flash">DeepSeek v4.1 Flash (\u0411\u044B\u0441\u0442\u0440\u044B\u0439)</option>
                <option value="claude-sonnet-5-5">Claude Sonnet 5.5 (\u0418\u043D\u0436\u0435\u043D\u0435\u0440\u043D\u044B\u0439)</option>
                <option value="gpt-6-astra">GPT-6 Astra (\u041B\u043E\u0433\u0438\u043A\u0430)</option>
            </select>
            <button id="runPlaygroundBtn">\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0437\u0430\u043F\u0440\u043E\u0441</button>
            <div class="metric-row">
                <span id="ttftMetric">TTFT: --</span>
                <span id="totalTimeMetric">\u0412\u0440\u0435\u043C\u044F: --</span>
            </div>
            <div class="code-output" id="playgroundOutput" style="display: none;"></div>
        </div>
    </div>

    <!-- TAB 3: DIAGNOSTICS -->
    <div class="tab-panel" id="diagTab">
        <div class="card">
            <div class="card-title">\u0421\u0435\u0442\u0435\u0432\u0430\u044F \u0434\u0438\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0430</div>
            <button class="secondary" id="pingBtn">\u0417\u0430\u043C\u0435\u0440\u0438\u0442\u044C \u0441\u0435\u0442\u0435\u0432\u043E\u0439 \u043E\u0442\u043A\u043B\u0438\u043A</button>
            <div class="metric-row" style="margin-top: 6px;">
                <span>\u042D\u043D\u0434\u043F\u043E\u0438\u043D\u0442:</span>
                <code>${a}</code>
            </div>
            <div class="metric-row">
                <span>\u0417\u0430\u0434\u0435\u0440\u0436\u043A\u0430:</span>
                <span id="pingOutput" style="font-weight: 600;">\u041D\u0435 \u0437\u0430\u043C\u0435\u0440\u044F\u043B\u0430\u0441\u044C</span>
            </div>
        </div>

        <div class="card">
            <div class="card-title">\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430\u0446\u0438\u044F \u0438 SDK</div>
            <div style="font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 6px;">
                \u041E\u0444\u0438\u0446\u0438\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u043C\u043E\u0434\u0435\u043B\u0435\u0439, \u0442\u0430\u0440\u0438\u0444\u044B \u0438 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430\u0446\u0438\u044F API.
            </div>
            <button class="secondary" id="docsBtn">\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430\u0446\u0438\u044E</button>
        </div>
    </div>

    <script>
        const vscode = acquireVsCodeApi();

        // Tabs logic
        document.querySelectorAll('.tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                const targetId = tab.getAttribute('data-tab');
                document.getElementById(targetId).classList.add('active');
            });
        });

        // Config actions
        document.getElementById('saveKeyBtn').addEventListener('click', () => {
            const val = document.getElementById('apiKeyInput').value;
            vscode.postMessage({ type: 'saveKey', value: val });
        });

        document.getElementById('billingBtn').addEventListener('click', () => {
            vscode.postMessage({ type: 'openBilling' });
        });

        document.getElementById('modelSelect').addEventListener('change', (e) => {
            vscode.postMessage({ type: 'changeModel', value: e.target.value });
        });

        document.getElementById('configProjBtn').addEventListener('click', () => {
            vscode.postMessage({ type: 'configureProject' });
        });

        // Diagnostics
        document.getElementById('pingBtn').addEventListener('click', () => {
            const out = document.getElementById('pingOutput');
            out.textContent = '\u0417\u0430\u043C\u0435\u0440...';
            vscode.postMessage({ type: 'testPing' });
        });

        document.getElementById('docsBtn').addEventListener('click', () => {
            vscode.postMessage({ type: 'openBilling' });
        });

        // Playground
        const runBtn = document.getElementById('runPlaygroundBtn');
        const promptInput = document.getElementById('promptInput');
        const playgroundOutput = document.getElementById('playgroundOutput');
        const ttftMetric = document.getElementById('ttftMetric');
        const totalTimeMetric = document.getElementById('totalTimeMetric');

        runBtn.addEventListener('click', () => {
            const prompt = promptInput.value.trim();
            if (!prompt) return;

            playgroundOutput.style.display = 'block';
            playgroundOutput.textContent = '\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u043A \u0448\u043B\u044E\u0437\u0443...\\n';
            ttftMetric.textContent = 'TTFT: \u0437\u0430\u043C\u0435\u0440...';
            totalTimeMetric.textContent = '\u0412\u0440\u0435\u043C\u044F: \u0437\u0430\u043C\u0435\u0440...';
            runBtn.disabled = true;

            const selectedModel = document.getElementById('playgroundModel').value;
            vscode.postMessage({
                type: 'runPlayground',
                prompt: prompt,
                model: selectedModel
            });
        });

        window.addEventListener('message', event => {
            const msg = event.data;
            if (msg.type === 'pingResult') {
                const out = document.getElementById('pingOutput');
                if (msg.latency >= 0) {
                    out.textContent = msg.latency + ' \u043C\u0441 (\u041F\u0440\u044F\u043C\u043E\u0439 RU)';
                    out.style.color = '#4ade80';
                } else {
                    out.textContent = '\u041E\u0448\u0438\u0431\u043A\u0430: ' + (msg.error || '\u0442\u0430\u0439\u043C\u0430\u0443\u0442');
                    out.style.color = '#f87171';
                }
            } else if (msg.type === 'configDone') {
                const status = document.getElementById('configStatus');
                status.textContent = '\u0421\u043E\u0437\u0434\u0430\u043D\u043E ' + (msg.files ? msg.files.length : 0) + ' \u0444\u0430\u0439\u043B\u043E\u0432 (.cursorrules, .windsurfrules, .aider...)';
            } else if (msg.type === 'playgroundTtft') {
                ttftMetric.textContent = 'TTFT: ' + msg.ttft + ' \u043C\u0441';
            } else if (msg.type === 'playgroundChunk') {
                if (playgroundOutput.textContent === '\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u043A \u0448\u043B\u044E\u0437\u0443...\\n') {
                    playgroundOutput.textContent = '';
                }
                playgroundOutput.textContent += msg.text;
                playgroundOutput.scrollTop = playgroundOutput.scrollHeight;
            } else if (msg.type === 'playgroundDone') {
                totalTimeMetric.textContent = '\u0412\u0440\u0435\u043C\u044F: ' + msg.totalTime + ' \u043C\u0441';
                runBtn.disabled = false;
            } else if (msg.type === 'playgroundError') {
                playgroundOutput.textContent += '\\n[\u041E\u0448\u0438\u0431\u043A\u0430]: ' + msg.error;
                playgroundOutput.style.color = '#f87171';
                runBtn.disabled = false;
            }
        });
    </script>
</body>
</html>`}};0&&(module.exports={activate});

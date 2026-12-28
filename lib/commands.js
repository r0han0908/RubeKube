'use strict';
const {KNOWN,resourceName}=require('./packs');
// Lexes shell-style quotes but never starts or evaluates a shell.
function tokenize(text){
 if(typeof text!=='string'||text.length>16000)throw Error('Command too long');
 const out=[];let word='',quote='',inWord=false;
 for(let i=0;i<text.length;i++){let c=text[i];
  if(quote){if(c===quote){quote='';continue}if(c==='\\'&&quote==='"'&&i+1<text.length&&['"','\\'].includes(text[i+1])){word+=text[++i];continue}word+=c;continue}
  if(c==="'"||c==='"'){quote=c;inWord=true;continue}
  if(/\s/.test(c)){if(inWord){out.push(word);word='';inWord=false}continue}
  if(c==='\\'){if(i+1===text.length)throw Error('Incomplete escape');word+=text[++i];inWord=true;continue}
  if([';','|','&','<','>','`'].includes(c)||c==='$'&&text[i+1]==='(')throw Error('No shell operators or substitution. Run a single kubectl command.');
  word+=c;inWord=true;
 }
 if(quote)throw Error('Unclosed quote');if(inWord)out.push(word);return out;
}
const allowed=new Set(['get','describe','logs','exec','top','rollout','scale','set','patch','label','annotate','delete','create','expose','wait','run','edit']);
const DENY=/^(?:--(?:as(?:-group|-uid)?|kubeconfig|kuberc|context|cluster|user|server|token|username|password|certificate-authority|client-certificate|client-key|insecure-skip-tls-verify|tls-server-name|proxy-url|namespace|all-namespaces|raw|filename|kustomize|cache-dir|profile|profile-output|certificate-authority-data|request-timeout|template|log-file|log_file|log-dir|log_dir|v|vmodule|field-manager|external-ip|overrides)(?:=|$)|-(?:n|A|f|k|s)(?:.*)$)/;
function commandArgs(text){
 const a=tokenize(text.trim());if(a[0]!=='kubectl')throw Error('Enter a single kubectl command (or help/clear).');
 const args=a.slice(1),verb=args[0];if(!allowed.has(verb))throw Error('Unsupported command. Use the YAML editor for apply/replace; no host shell or cluster-wide administration.');
 const end=verb==='exec'&&args.includes('--')?args.indexOf('--'):args.length;
 const relevant=args.slice(1,end);
 for(const arg of relevant){
  if(DENY.test(arg)||/^-(?:o|p|c|l|v)[^=].+/.test(arg)||arg==='-v')throw Error('This flag is blocked. The lab chooses its context and namespace; use the manifest editor for files.');
  if(arg.startsWith('-')&&/^--(?:watch|watch-only|interactive|tty|stdin|attach|edit|edit-before-create)(?:=|$)/.test(arg))throw Error('Long-running interactive streams are not supported.');
  if(arg==='-w'||arg==='-i'||arg==='-t'||arg==='-it'||arg==='-ti')throw Error('Use a non-interactive command.');
  if(arg.startsWith('--output=')&&/template|jsonpath-file|custom-columns-file/.test(arg)||arg.startsWith('-o=')&&/template|jsonpath-file|custom-columns-file/.test(arg)||/^(go-template|go-template-file|jsonpath-file|custom-columns-file)(=|$)/.test(arg))throw Error('File-based output templates are disabled.');
  if(arg.startsWith('--from-file')||arg.startsWith('--from-env-file')||arg.startsWith('--patch-file')||arg.startsWith('--env-file'))throw Error('Host file access is disabled. Use the manifest editor.');
 }
 if(verb==='set'&& !['env','image','resources','selector'].includes(args[1]))throw Error('Use supported set commands: env, image, resources, selector.');
 if(verb==='rollout'&&!['status','history','restart','undo','pause','resume'].includes(args[1]))throw Error('Unsupported rollout subcommand.');
 if(verb==='create'&&!['deployment','service','configmap','job','cronjob'].includes(args[1]))throw Error('Create this resource with the YAML editor instead.');
 if(verb==='edit'){
  if(args.length<2||args.length>3)throw Error('Use kubectl edit RESOURCE NAME');
  const [kind,name]=args[1].includes('/')?args[1].split('/'):args.slice(1);
  if(!KNOWN.has(kind)||!resourceName.test(name||''))throw Error('Unsupported resource for editor');
  return {edit:{kind,name}};
 }
 if(verb==='exec'&&!args.includes('--'))throw Error('Use kubectl exec POD -- COMMAND');
 if(verb==='get'&&args.slice(1).some(x=>x==='--help'))throw Error('Use help in the lab.');
 // Limit attachment to namespaced workload operations. RBAC is the primary boundary.
 return {args};
}
module.exports={tokenize,commandArgs};

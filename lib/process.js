'use strict';
const { spawn } = require('node:child_process');
const MAX = 1024 * 1024;
function run(file, args, opts={}) {
  return new Promise(resolve => {
    let child;
    let stdout='', stderr='', ended=false, timedOut=false, truncated=false;
    const finish=(code,err)=>{if(ended)return;ended=true;clearTimeout(timer);resolve({code,stdout,stderr:stderr+(err?'\n'+err.message:'')+(timedOut?'\nCommand timed out.':'')+(truncated?'\nOutput truncated.':''),display:[file,...args].join(' ')})};
    let timer;
    try{child=spawn(file,args,{shell:false,env:opts.env||process.env,windowsHide:true,stdio:['pipe','pipe','pipe']});}
    catch(err){finish(-1,err);return}
    const capture=(key,buf)=>{const s=buf.toString();if(key==='out')stdout=(stdout+s).slice(-MAX);else stderr=(stderr+s).slice(-MAX);if(stdout.length>=MAX||stderr.length>=MAX)truncated=true;opts.onOutput?.(s)};
    child.stdout.on('data',b=>capture('out',b));
    child.stderr.on('data',b=>capture('err',b));
    child.on('error',e=>finish(-1,e));
    child.on('close',code=>finish(code??-1));
    child.stdin.on('error',()=>{});
    if(opts.input!==undefined)child.stdin.end(opts.input);else child.stdin.end();
    timer=setTimeout(()=>{if(ended)return;timedOut=true;child.kill();setTimeout(()=>{if(!ended){child.kill('SIGKILL');finish(-1)}},3000).unref()},opts.timeout||45000);
  });
}
function must(result,label){if(result.code!==0)throw new Error(label+': '+(result.stderr.trim()||result.stdout.trim()||'exit code '+result.code).slice(-6000));return result.stdout}
module.exports={run,must};

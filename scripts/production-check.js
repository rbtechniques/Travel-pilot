import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

function validHttpsUrl(value) {
  try{return Boolean(value)&&new URL(value).protocol==='https:';}catch{return false;}
}

const statusUrl=process.env.TRAVELPILOT_PROVIDER_STATUS_URL?.trim()||'';
const actionUrl=process.env.TRAVELPILOT_PROVIDER_ACTION_URL?.trim()||'';
const providerKey=process.env.TRAVELPILOT_PROVIDER_API_KEY?.trim()||'';
const aiKey=process.env.OPENAI_API_KEY?.trim()||'';
const aiCode=process.env.TRAVELPILOT_AI_ACCESS_CODE?.trim()||'';
const phpConfig=existsSync(new URL('../php/config.example.php',import.meta.url));
const phpAvailable=spawnSync('php',['-v'],{stdio:'ignore'}).status===0;
const mysqlAvailable=spawnSync('mysql',['--version'],{stdio:'ignore'}).status===0;

const checks={
  aiServerConfigured:Boolean(aiKey&&/^sk-[A-Za-z0-9_-]{16,253}$/.test(aiKey)&&/^[!-~]{16,128}$/.test(aiCode)),
  providerStatusConfigured:statusUrl?validHttpsUrl(statusUrl)&&providerKey.length>=16:false,
  providerActionsConfigured:actionUrl?validHttpsUrl(actionUrl)&&providerKey.length>=16:false,
  phpRuntimeAvailable:phpAvailable,
  mysqlClientAvailable:mysqlAvailable,
  phpConfigTemplateAvailable:phpConfig,
};
const blockers=[];
if(statusUrl&&!checks.providerStatusConfigured)blockers.push('provider status URL/key configuration');
if(actionUrl&&!checks.providerActionsConfigured)blockers.push('provider action URL/key configuration');

console.log(JSON.stringify({checks,blockers,phpConfigNote:'Copy php/config.example.php outside htdocs and configure a private travelpilot-config.php for live MySQL'},null,2));
process.exit(blockers.length?1:0);

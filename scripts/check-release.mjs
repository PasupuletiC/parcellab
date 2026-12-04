import {readFileSync,existsSync} from 'node:fs';
import {evaluateReleasePolicy} from './release-policy.mjs';
const a=JSON.parse(readFileSync('licensing/release-approval.json','utf8'));
const result=evaluateReleasePolicy(a,existsSync('LICENSE'));
console.log(JSON.stringify(result,null,2));
if(!result.ready)process.exitCode=1;

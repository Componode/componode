import { loadWorkloadEnv, loadPrivateEnv } from './env.js';
import { composeDown } from './compose.js';

const env = loadWorkloadEnv();
const secrets = loadPrivateEnv();
console.log(`[e2e:down] removing only the ${env.composeProject} Compose project`);
composeDown({ ...process.env, ...secrets, PW_COMPOSE_PROJECT: env.composeProject });
console.log('[e2e:down] done');

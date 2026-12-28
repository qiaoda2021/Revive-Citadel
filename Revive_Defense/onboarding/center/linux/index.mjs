// The authenticated kit CLI checks owner approval before calling activate.
export {dependencies} from './doctor.mjs';
export {switchIngress,pauseIngress,checkIngress,maintenance} from './ingress.mjs';
import { requireMaintenance } from './ingress.mjs';
import { workflow } from './install.mjs';
import { system } from './system.mjs';

export const { doctor, inspect, install, activate, rollback } = workflow(system, requireMaintenance);

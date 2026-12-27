// The authenticated kit CLI checks owner approval before calling activate.
import { workflow } from './install.mjs';
import { system } from './system.mjs';

export const { inspect, install, activate, rollback } = workflow(system);

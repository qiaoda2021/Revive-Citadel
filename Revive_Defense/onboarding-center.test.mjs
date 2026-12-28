// Include onboarding in the existing Revive_Defense/*.test.mjs CI suite.
// Browser coverage stays in onboarding/center/ui.test.cjs (Edge + Playwright).
import './onboarding/onboarding.test.mjs';
import './onboarding/center/center.test.mjs';
import './onboarding/center/guided.test.mjs';
import './onboarding/center/ingress.test.mjs';
import './onboarding/center/proof.test.mjs';
import './onboarding/center/dna/dna.test.mjs';
import './onboarding/center/dna/blueprint.test.mjs';
import './onboarding/center/dna/archive.test.mjs';
import './onboarding/center/dna/revive-schema.test.mjs';
import './onboarding/center/linux/install.test.mjs';
import './onboarding/center/linux/ingress.test.mjs';

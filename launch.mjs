import { main } from './server/managed-launch.mjs';
// Preserve the old filename for shortcuts without creating a detached backend.
main().catch(error => {
  console.error('Ranger Console: '+error.message);
  process.exitCode=1;
});

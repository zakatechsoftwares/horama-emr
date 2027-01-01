// Child process for the S1 notice test: run the follow-up and die the moment the first notice is
// broadcast (the notice row is already saved by then). Argument: the payment reference.
const { wsManager } = require('../../dist/lib/wsManager');
wsManager.broadcast = () => process.exit(7);
require('../../dist/services/paystack').finishFollowUp(process.argv[2]).then(() => process.exit(0), () => process.exit(1));

// Child process for the S1 follow-up test: start the follow-up for one payment and die in the middle of it,
// the way a server restart would (no catch block runs). Argument: the payment reference.
const ppi = require('../../dist/services/providerInvoicePayment');
const die = () => { process.exit(7); };
// Old and new names of the clinical step; whichever the code calls, the process stops there.
ppi.runPaymentFollowUp = die;
if (ppi.runPaymentClinical) ppi.runPaymentClinical = die;
require('../../dist/services/paystack').finishFollowUp(process.argv[2]).then(() => process.exit(0), () => process.exit(1));

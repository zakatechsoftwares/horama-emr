// Shown when an investigation request is missing the doctor's clinical details,
// which are required on every request (they go on the request and the lab report).
export const CLINICAL_DETAILS_REQUIRED =
  "Clinical details are required for every investigation request — please describe the clinical indication.";

// Shown when a laboratory test is requested without the specimen type, which the
// requesting doctor selects for each lab test.
export const SPECIMEN_TYPE_REQUIRED =
  "Select the specimen type for every laboratory test requested.";

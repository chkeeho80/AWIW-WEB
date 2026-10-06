// The runtime owns process liveness. The common manager owns durable resource
// receipts, including GPU residency between requests and unknown work on restart.
export function createLocalAiExecutionAdapter({runtime}){
  if(!runtime?.execution)throw new TypeError('A managed local AI runtime is required.');
  return{
    listEnvironments:()=>runtime.execution.environments(),
    listOperations:environment=>runtime.execution.operations(environment),
    readOperation:receipt=>runtime.execution.readOperation(receipt),
    beforeResourceAdmission:candidate=>runtime.execution.beforeResourceAdmission(candidate),
    // No PID adoption or arbitrary cancellation endpoint is exposed. Existing
    // request cancellation remains in the runtime that owns its request.
  };
}

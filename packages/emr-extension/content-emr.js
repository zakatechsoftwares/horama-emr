console.log("[EMR Claims Extension] EMR content script loaded.");

window.addEventListener("EMR_CLAIM_SELECTED", (event) => {
  const claimData = event.detail;
  console.log("[EMR Claims Extension] Selected claim details received:", claimData);
  
  chrome.storage.local.set({ activeClaim: claimData }, () => {
    console.log("[EMR Claims Extension] Claim stored in local storage.");
  });
});

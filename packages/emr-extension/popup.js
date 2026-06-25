document.addEventListener("DOMContentLoaded", () => {
  const statusBadge = document.getElementById("status-badge");
  const claimInfo = document.getElementById("claim-info");
  const patientNameEl = document.getElementById("patient-name");
  const policyNoEl = document.getElementById("policy-no");
  const authCodeEl = document.getElementById("auth-code");
  const claimAmountEl = document.getElementById("claim-amount");
  const clearBtn = document.getElementById("clear-btn");

  function updatePopup() {
    chrome.storage.local.get("activeClaim", (data) => {
      const claim = data.activeClaim;
      if (claim) {
        statusBadge.textContent = "Ready";
        statusBadge.className = "badge badge-ready";
        patientNameEl.textContent = claim.patientName;
        policyNoEl.textContent = claim.policyNo || "—";
        authCodeEl.textContent = claim.authCode || "—";
        claimAmountEl.textContent = "₦" + Number(claim.claimAmount).toLocaleString();
        
        claimInfo.style.display = "block";
        clearBtn.disabled = false;
      } else {
        statusBadge.textContent = "No Claim";
        statusBadge.className = "badge badge-empty";
        claimInfo.style.display = "none";
        clearBtn.disabled = true;
      }
    });
  }

  clearBtn.addEventListener("click", () => {
    chrome.storage.local.remove("activeClaim", () => {
      updatePopup();
    });
  });

  updatePopup();
});

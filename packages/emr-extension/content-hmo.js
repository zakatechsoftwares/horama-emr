console.log("[EMR Claims Extension] HMO content script loaded.");

function initAutofill() {
  chrome.storage.local.get("activeClaim", (data) => {
    const claim = data.activeClaim;
    if (!claim) {
      console.log("[EMR Claims Extension] No active claim in local storage.");
      return;
    }

    console.log("[EMR Claims Extension] Found active claim:", claim);
    injectFloatingButton(claim);
  });
}

function injectFloatingButton(claim) {
  // Check if button already exists
  if (document.getElementById("emr-rpa-floating-btn")) return;

  // Create UI container
  const container = document.createElement("div");
  container.id = "emr-rpa-floating-btn";
  container.style.position = "fixed";
  container.style.bottom = "24px";
  container.style.right = "24px";
  container.style.zIndex = "999999";
  container.style.fontFamily = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  // Create style element
  const style = document.createElement("style");
  style.textContent = `
    .emr-btn {
      background: linear-gradient(135deg, #2dd4bf, #0d9488);
      color: #0f172a;
      border: none;
      padding: 12px 20px;
      font-weight: 700;
      font-size: 14px;
      border-radius: 50px;
      cursor: pointer;
      box-shadow: 0 10px 25px rgba(13, 148, 136, 0.4), 0 4px 10px rgba(0, 0, 0, 0.3);
      display: flex;
      align-items: center;
      gap: 8px;
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    }
    .emr-btn:hover {
      transform: translateY(-3px) scale(1.03);
      box-shadow: 0 15px 30px rgba(13, 148, 136, 0.5), 0 6px 12px rgba(0, 0, 0, 0.4);
    }
    .emr-btn:active {
      transform: translateY(-1px) scale(0.98);
    }
    .emr-tooltip {
      position: absolute;
      bottom: 100%;
      right: 0;
      margin-bottom: 12px;
      width: 260px;
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 12px;
      color: #f8fafc;
      font-size: 12px;
      box-shadow: 0 10px 20px rgba(0,0,0,0.5);
      backdrop-filter: blur(8px);
      display: none;
      pointer-events: none;
      transform: translateY(10px);
      opacity: 0;
      transition: all 0.3s ease;
    }
    #emr-rpa-floating-btn:hover .emr-tooltip {
      display: block;
      transform: translateY(0);
      opacity: 1;
    }
    .emr-tooltip-title {
      font-weight: 700;
      color: #2dd4bf;
      margin-bottom: 4px;
      font-size: 13px;
    }
  `;
  document.head.appendChild(style);

  // HTML content
  container.innerHTML = `
    <div class="emr-tooltip">
      <div class="emr-tooltip-title">Claim Ready to Autofill</div>
      <div style="margin-bottom: 4px;"><strong>Patient:</strong> ${claim.patientName}</div>
      <div style="margin-bottom: 4px;"><strong>Policy No:</strong> ${claim.policyNo || '—'}</div>
      <div style="margin-bottom: 4px;"><strong>Auth Code:</strong> ${claim.authCode || '—'}</div>
      <div><strong>Amount:</strong> ₦${Number(claim.claimAmount).toLocaleString()}</div>
    </div>
    <button class="emr-btn">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="m13 2-2 10h9L9 22l2-10H3L13 2z"/>
      </svg>
      Autofill EMR Claim
    </button>
  `;

  document.body.appendChild(container);

  // Click Action
  container.querySelector(".emr-btn").addEventListener("click", () => {
    executeAutofill(claim);
  });
}

function setValue(input, value) {
  if (!input) return;
  input.value = value;
  // Trigger input, change and blur events for SPA frameworks (React/Vue/Angular)
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.dispatchEvent(new Event("blur", { bubbles: true }));
}

function executeAutofill(claim) {
  console.log("[EMR Claims Extension] Executing autofill logic...");

  const matchers = {
    memberId: ["#member_id", "#policy_no", "input[name*='member']", "input[name*='policy']", "input[name*='card']", "input[placeholder*='Policy']", "input[placeholder*='Member']"],
    patientName: ["#patient_name", "#fullname", "input[name*='name']", "input[name*='patient']", "input[placeholder*='Name']", "input[placeholder*='fullname']"],
    authCode: ["#auth_code", "#code", "input[name*='auth']", "input[name*='code']", "input[name*='approval']", "input[placeholder*='Auth']", "input[placeholder*='Approval']"],
    totalAmount: ["#total_amount", "#amount", "input[name*='amount']", "input[name*='cost']", "input[name*='total']", "input[placeholder*='Amount']", "input[placeholder*='Cost']"],
    diagnosis: ["#diagnosis", "#icd10", "input[name*='diagnosis']", "input[name*='disease']", "textarea[name*='diagnosis']", "input[placeholder*='Diagnosis']"],
    treatments: ["#treatments_list", "#procedures", "textarea[name*='treatment']", "textarea[name*='procedure']", "textarea[name*='service']", "textarea[placeholder*='Treatment']", "textarea[placeholder*='Procedure']"]
  };

  function findAndFill(field, value) {
    const list = matchers[field];
    for (const selector of list) {
      const el = document.querySelector(selector);
      if (el) {
        console.log(`[EMR Claims Extension] Matched ${field} using selector: ${selector}`);
        setValue(el, value);
        highlightElement(el);
        return true;
      }
    }
    console.warn(`[EMR Claims Extension] Could not find field for ${field}`);
    return false;
  }

  // Populate basic inputs
  findAndFill("memberId", claim.policyNo || "");
  findAndFill("patientName", claim.patientName || "");
  findAndFill("authCode", claim.authCode || "");
  findAndFill("totalAmount", claim.claimAmount || "");
  findAndFill("diagnosis", claim.diagnosis || "Medical Treatment");
  
  // Format services/lines for treatments box
  const treatmentText = (claim.lines || []).map(line => `- ${line.description} (Qty: ${line.quantity})`).join("\n");
  findAndFill("treatments", treatmentText);

  // Alert/Notification
  showFlashMessage("EMR Claim Autofilled!");
}

function highlightElement(el) {
  const originalBorder = el.style.border;
  const originalTransition = el.style.transition;
  el.style.transition = "border 0.3s ease";
  el.style.border = "2px solid #2dd4bf";
  setTimeout(() => {
    el.style.border = originalBorder;
    el.style.transition = originalTransition;
  }, 2000);
}

function showFlashMessage(text) {
  const flash = document.createElement("div");
  flash.style.position = "fixed";
  flash.style.top = "20px";
  flash.style.left = "50%";
  flash.style.transform = "translateX(-50%)";
  flash.style.backgroundColor = "#0d9488";
  flash.style.color = "#ffffff";
  flash.style.padding = "10px 20px";
  flash.style.borderRadius = "8px";
  flash.style.fontWeight = "600";
  flash.style.fontSize = "14px";
  flash.style.boxShadow = "0 4px 12px rgba(0,0,0,0.2)";
  flash.style.zIndex = "9999999";
  flash.textContent = text;
  document.body.appendChild(flash);
  setTimeout(() => {
    flash.remove();
  }, 3000);
}

// Check for updates periodically or on dynamic page load
initAutofill();
// Listen for page navigation/history changes inside SPAs
window.addEventListener("focus", initAutofill);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") initAutofill();
});

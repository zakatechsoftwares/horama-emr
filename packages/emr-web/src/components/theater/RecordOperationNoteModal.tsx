import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { TheaterCase, recordTheaterOperationNote, getAnaesthesiaRecord } from "@/lib/api/theater";
import { OperationNoteForm } from "./OperationNoteForm";

export function RecordOperationNoteModal({ theaterCase, onClose, onSuccess }: { theaterCase: TheaterCase; onClose: () => void; onSuccess: () => void }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Pulls the technique(s) already recorded on the intraoperative anaesthesia
  // record (Details form, multi-select) so the doctor doesn't have to retype
  // what the anaesthetist already entered.
  const { data: anaesthesiaRecord } = useQuery({
    queryKey: ["anaesthesia-record", theaterCase.id],
    queryFn: () => getAnaesthesiaRecord(theaterCase.id),
  });

  const modalContent = (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Operative Note — {theaterCase.patient.firstName} {theaterCase.patient.lastName}</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </div>
        <div style={{ padding: "20px 24px", maxHeight: "70vh", overflowY: "auto" }}>
          <OperationNoteForm
            initial={{
              surgeon: `${theaterCase.surgeon.firstName} ${theaterCase.surgeon.lastName}`,
              anaesthetist: theaterCase.anaesthetist ? `${theaterCase.anaesthetist.firstName} ${theaterCase.anaesthetist.lastName}` : "",
              procedure: theaterCase.procedureName,
            }}
            anaesthesiaTypeHint={anaesthesiaRecord?.anaesthesiaTechnique?.length ? anaesthesiaRecord.anaesthesiaTechnique.join(", ") : undefined}
            save={async (fields) => {
              const { operationNote } = await recordTheaterOperationNote(theaterCase.id, {
                ...fields,
                periOperativeNurseId: theaterCase.circulatingNurse?.id || theaterCase.scrubNurse?.id || undefined,
                estimatedBloodLossMl: fields.estimatedBloodLossMl || undefined,
              });
              return operationNote;
            }}
            onSaved={() => { onSuccess(); onClose(); }}
            onCancel={onClose}
          />
        </div>
      </div>
    </div>
  );

  // Portalled to document.body rather than rendered in place: this modal is
  // triggered from inside TheaterQueueTable, which sits inside a
  // .table-scroll-container.animate-fade-up ancestor. That container's fade-up
  // animation leaves a persistent (if visually no-op) `transform: translateY(0)`
  // behind via animation-fill-mode, and any transformed ancestor becomes the
  // containing block for `position: fixed` descendants — trapping and clipping
  // the modal inside that scrollable table area instead of covering the full
  // viewport, which is exactly the broken/cut-off rendering this was producing.
  if (!mounted) return null;
  return createPortal(modalContent, document.body);
}

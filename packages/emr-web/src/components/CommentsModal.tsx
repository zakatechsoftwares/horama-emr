import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";

interface CommentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  entityId: string;
  entityType: "expenses" | "requisitions";
}

export function CommentsModal({ isOpen, onClose, entityId, entityType }: CommentsModalProps) {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [newComment, setNewComment] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: [entityType, entityId, "comments"],
    queryFn: () => api.get(`/finance/${entityType}`).then(r => r.data),
    enabled: isOpen && entityType === "expenses"
  });
  
  const { data: reqData, isLoading: reqLoading } = useQuery({
    queryKey: [entityType, entityId, "comments"],
    queryFn: () => api.get(`/requisitions`).then(r => r.data),
    enabled: isOpen && entityType === "requisitions"
  });

  const items = entityType === "expenses" ? data : reqData;
  const item = items?.find((i: any) => i.id === entityId);
  const comments = item?.comments || [];
  const isFetching = entityType === "expenses" ? isLoading : reqLoading;

  const postMutation = useMutation({
    mutationFn: (comment: string) => {
      const endpoint = entityType === "expenses" ? `/finance/expenses/${entityId}/comments` : `/requisitions/${entityId}/comments`;
      return api.post(endpoint, { comment }).then(r => r.data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [entityType, entityId, "comments"] });
      // Also invalidate the main lists
      queryClient.invalidateQueries({ queryKey: ["finance-expenses"] });
      queryClient.invalidateQueries({ queryKey: ["requisitions"] });
      setNewComment("");
    }
  });

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop">
      <div className="modal-content animate-fade-up" style={{ maxWidth: 500, padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 600 }}>Discussion / Comments</h2>
          <button className="btn btn-secondary" onClick={onClose} style={{ padding: "4px 8px" }}>✕</button>
        </div>

        <div style={{ 
          background: "var(--background)", 
          borderRadius: 8, 
          padding: 16, 
          maxHeight: 300, 
          overflowY: "auto", 
          marginBottom: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12
        }}>
          {isFetching ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)" }}>Loading comments...</div>
          ) : comments.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)" }}>No comments yet. Start the conversation!</div>
          ) : (
            comments.map((c: any) => {
              const isMine = c.userId === user?.id;
              return (
                <div key={c.id} style={{ 
                  display: "flex", 
                  flexDirection: "column", 
                  alignItems: isMine ? "flex-end" : "flex-start" 
                }}>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: 4 }}>
                    {c.user?.firstName} {c.user?.lastName} ({c.user?.role}) • {new Date(c.createdAt).toLocaleTimeString()}
                  </div>
                  <div style={{ 
                    background: isMine ? "var(--teal-500)" : "var(--glass-bg)", 
                    color: isMine ? "#fff" : "inherit",
                    padding: "8px 12px", 
                    borderRadius: 8,
                    border: isMine ? "none" : "1px solid var(--glass-border)",
                    maxWidth: "85%"
                  }}>
                    {c.comment}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Type your comment..." 
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newComment.trim()) postMutation.mutate(newComment);
            }}
          />
          <button 
            className="btn btn-primary" 
            onClick={() => postMutation.mutate(newComment)}
            disabled={!newComment.trim() || postMutation.isPending}
          >
            {postMutation.isPending ? "..." : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}

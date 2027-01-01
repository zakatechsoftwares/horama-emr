// Stand-in for the API client: answers the way the test asks (window.__answer).
export const api = {
  post: async () => {
    const a = (window as any).__answer || { status: 400, error: "Incorrect current password" };
    if (a.status === 200) return { data: { ok: true } };
    throw { response: { status: a.status, data: { error: a.error } } };
  },
};

import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

export const authApi = {
  getLoginUrl: () => api.get("/auth/discord/login").then((r) => r.data),
  me: () => api.get("/auth/me").then((r) => r.data),
  passwordLogin: (discord_user_id, password) =>
    api.post("/auth/password-login", { discord_user_id, password }).then((r) => r.data),
  logout: () => api.post("/auth/logout").then((r) => r.data),
};

export const settingsApi = {
  get: () => api.get("/settings").then((r) => r.data),
  update: (data) => api.put("/settings", data).then((r) => r.data),
};

export const discordApi = {
  roles: () => api.get("/discord/roles").then((r) => r.data),
  channels: () => api.get("/discord/channels").then((r) => r.data),
  setupCvButton: () => api.post("/discord/setup-cv-button").then((r) => r.data),
  setupLeaveButton: () => api.post("/discord/setup-leave-button").then((r) => r.data),
};

export const cvApi = {
  list: (status) => api.get("/cvs", { params: status ? { status } : {} }).then((r) => r.data),
  approve: (id) => api.post(`/cvs/${id}/approve`).then((r) => r.data),
  reject: (id) => api.post(`/cvs/${id}/reject`).then((r) => r.data),
  update: (id, body) => api.patch(`/cvs/${id}`, body).then((r) => r.data),
  delete: (id) => api.delete(`/cvs/${id}`).then((r) => r.data),
  batch: (action, ids) => api.post("/cvs/batch", { action, ids }).then((r) => r.data),
};

export const leaveApi = {
  list: (status) => api.get("/leaves", { params: status ? { status } : {} }).then((r) => r.data),
  approve: (id) => api.post(`/leaves/${id}/approve`).then((r) => r.data),
  reject: (id) => api.post(`/leaves/${id}/reject`).then((r) => r.data),
  delete: (id) => api.delete(`/leaves/${id}`).then((r) => r.data),
  batch: (action, ids) => api.post("/leaves/batch", { action, ids }).then((r) => r.data),
};

export const trashApi = {
  listCvs: () => api.get("/trash/cvs").then((r) => r.data),
  listLeaves: () => api.get("/trash/leaves").then((r) => r.data),
  permanentDeleteCv: (id) => api.delete(`/trash/cvs/${id}`).then((r) => r.data),
  permanentDeleteLeave: (id) => api.delete(`/trash/leaves/${id}`).then((r) => r.data),
  restoreCv: (id) => api.post(`/trash/cvs/${id}/restore`).then((r) => r.data),
  restoreLeave: (id) => api.post(`/trash/leaves/${id}/restore`).then((r) => r.data),
  batchCvs: (action, ids) => api.post("/trash/cvs/batch", { action, ids }).then((r) => r.data),
  batchLeaves: (action, ids) => api.post("/trash/leaves/batch", { action, ids }).then((r) => r.data),
};

export const statsApi = {
  get: () => api.get("/stats").then((r) => r.data),
};

export const usersApi = {
  list: () => api.get("/users").then((r) => r.data),
};

export const finesApi = {
  list: (paid) => {
    const params = {};
    if (paid === true) params.paid = "true";
    if (paid === false) params.paid = "false";
    return api.get("/fines", { params }).then((r) => r.data);
  },
  markPaid: (id) => api.post(`/fines/${id}/mark-paid`).then((r) => r.data),
  markUnpaid: (id) => api.post(`/fines/${id}/mark-unpaid`).then((r) => r.data),
  summary: () => api.get("/fines/summary").then((r) => r.data),
  create: (body) => api.post("/fines", body).then((r) => r.data),
};

export const botApi = {
  status: () => api.get("/bot/status").then((r) => r.data),
  activity: (limit = 10) => api.get("/activity", { params: { limit } }).then((r) => r.data),
};

export const membersApi = {
  list: () => api.get("/members").then((r) => r.data),
  remove: (discordUserId, body) =>
    api.post(`/members/${discordUserId}/remove`, body).then((r) => r.data),
  setNickname: (discordUserId, nickname) =>
    api.put(`/members/${discordUserId}/nickname`, { nickname }).then((r) => r.data),
};

export const tasksApi = {
  list: (limit = 50) => api.get("/tasks", { params: { limit } }).then((r) => r.data),
  create: (body) => api.post("/tasks", body).then((r) => r.data),
  update: (id, body) => api.patch(`/tasks/${id}`, body).then((r) => r.data),
  delete: (id) => api.delete(`/tasks/${id}`).then((r) => r.data),
  togglePaid: (taskId, discordUserId) =>
    api.post(`/tasks/${taskId}/assignees/${discordUserId}/toggle-paid`).then((r) => r.data),
};

export const attendanceApi = {
  list: (limit = 50) => api.get("/attendance", { params: { limit } }).then((r) => r.data),
  create: (body) => api.post("/attendance", body).then((r) => r.data),
  update: (id, body) => api.patch(`/attendance/${id}`, body).then((r) => r.data),
  delete: (id) => api.delete(`/attendance/${id}`).then((r) => r.data),
};

export const actionsApi = {
  list: (limit = 50) => api.get("/actions", { params: { limit } }).then((r) => r.data),
  create: (formData) =>
    api.post("/actions", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }).then((r) => r.data),
  update: (id, body) => api.patch(`/actions/${id}`, body).then((r) => r.data),
  delete: (id) => api.delete(`/actions/${id}`).then((r) => r.data),
};

export const accessApprovalsApi = {
  listAdminCandidates: () => api.get("/auth/admins-list").then((r) => r.data),
  list: (status) => api.get("/access-approvals", { params: status ? { status } : {} }).then((r) => r.data),
  approve: (discordUserId, reason) =>
    api.post(`/access-approvals/${discordUserId}/approve`, { reason }).then((r) => r.data),
  reject: (discordUserId, reason) =>
    api.post(`/access-approvals/${discordUserId}/reject`, { reason }).then((r) => r.data),
  revoke: (discordUserId) => api.delete(`/access-approvals/${discordUserId}`).then((r) => r.data),
};


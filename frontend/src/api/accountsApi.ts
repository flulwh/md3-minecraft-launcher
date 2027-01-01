import { http } from "./http";
import type { YggdrasilLoginInput, PublicAccount, MicrosoftDeviceStart } from "./types";

export const accountsApi = {
  list: (): Promise<PublicAccount[]> => http.get("/api/v1/accounts"),
  get: (id: string): Promise<PublicAccount> => http.get(`/api/v1/accounts/${id}`),
  remove: (id: string): Promise<{ loggedOut: boolean }> =>
    http.del(`/api/v1/accounts/${id}`),
  createOffline: (username: string): Promise<PublicAccount> =>
    http.post("/api/v1/auth/offline", { username }),
  loginYggdrasil: (input: YggdrasilLoginInput): Promise<PublicAccount> =>
    http.post("/api/v1/auth/yggdrasil", input),
  refresh: (id: string): Promise<PublicAccount> =>
    http.post(`/api/v1/accounts/${encodeURIComponent(id)}/refresh`),
  startMicrosoft: (): Promise<MicrosoftDeviceStart> =>
    http.post("/api/v1/auth/microsoft/start", {}),
  pollMicrosoft: (deviceCode: string): Promise<PublicAccount | { pending: true }> =>
    http.post("/api/v1/auth/microsoft/poll", { deviceCode }),
};

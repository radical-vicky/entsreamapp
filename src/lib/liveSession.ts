export type LiveSessionCredentials = {
  token: string;
  serverUrl: string;
  sessionId: string;
  roomName: string;
  role: "creator" | "viewer";
  usageId: string;
};

let activeSession: LiveSessionCredentials | null = null;

export function setLiveSession(credentials: LiveSessionCredentials) {
  activeSession = credentials;
}

export function getLiveSession(): LiveSessionCredentials | null {
  return activeSession;
}

export function clearLiveSession() {
  activeSession = null;
}
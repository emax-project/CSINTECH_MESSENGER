import 'express-serve-static-core';
import 'socket.io';

// These fields are attached only after session verification in auth.js / index.js.
declare module 'express-serve-static-core' {
  interface Request {
    userId: string;
    sessionId: string;
  }
}
declare module 'socket.io' {
  interface Socket {
    userId: string;
    sessionId: string;
    device: 'desktop' | 'mobile';
  }
}

import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "../../../../src/auth/config";

export const { GET, POST } = toNextJsHandler(auth);

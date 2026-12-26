import express from "express";
import app from "./server/index.js";

// Vercel detects Express when the root entry file imports it.
export { express };
export default app;

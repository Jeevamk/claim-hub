import mongoose from "mongoose";
import { env } from "./env";

let listenersAttached = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("connected", () => {
    console.log(`MongoDB connected: ${mongoose.connection.host}`);
  });

  mongoose.connection.on("error", (error) => {
    console.error("MongoDB connection error:", error);
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("MongoDB disconnected");
  });
};

export const connectDB = async (uri: string = env.MONGODB_URI): Promise<void> => {
  // Silently drop query filter keys that are not defined in the schema
  // (stops arbitrary user-supplied fields from reaching MongoDB filters)
  mongoose.set("strictQuery", true);

  attachConnectionListeners();
  await mongoose.connect(uri);
};

export const disconnectDB = async (): Promise<void> => {
  await mongoose.connection.close();
};

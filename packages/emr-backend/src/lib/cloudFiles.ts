import type {Request, Response, NextFunction} from "express";
import {cloudMode} from "./tenant";

// Never let a Cloud attachment reach a storage provider or a data-URI fallback.
const fileRoutes = /^\/(?:patient-documents(?:\/.*)?|operation-notes\/[^/]+\/images(?:\/.*)?|requisitions\/[^/]+\/(?:upload|verify)-receipt\/?|investigations\/[^/]+\/(?:upload-image|(?:inline-image|image)\/[^/]+)\/?)$/i;
export function cloudFilePolicy(req:Request,res:Response,next:NextFunction) {
  if (!cloudMode) return next();
  const multipart = /^multipart\//i.test(req.headers["content-type"] || "");
  if (multipart || fileRoutes.test(req.path)) {
    res.status(403).json({error:"File attachments are unavailable on Cloud. Enter the details as text."});
    return;
  }
  next();
}

import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { UploadService } from "./upload.service.js";
import { requestUploadSchema, uploadParamsSchema } from "./upload.schemas.js";

export class UploadController {
  constructor(private readonly uploads: UploadService) {}

  request = async (req: Request, res: Response) => {
    const { purpose, contentType } = parse(requestUploadSchema, req.body);
    res.setHeader("Cache-Control", "no-store"); // contains a short-lived signature
    res.status(201).json({ data: await this.uploads.request(getMembership(req), purpose, contentType) });
  };

  complete = async (req: Request, res: Response) => {
    const { uploadId } = parse(uploadParamsSchema, req.params);
    res.json({ data: await this.uploads.complete(getMembership(req), uploadId) });
  };
}

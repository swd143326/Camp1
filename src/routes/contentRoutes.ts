import { Router } from "express";
import { prisma } from "../config/prisma";

export const contentRouter = Router();

contentRouter.get("/site-content", async (_req, res) => {
  const content = await prisma.siteContent.findUnique({ where: { id: 1 } });
  res.json(content);
});

contentRouter.get("/gallery", async (_req, res) => {
  const images = await prisma.galleryImage.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });
  res.json(images);
});

contentRouter.get("/amenities", async (_req, res) => {
  const amenities = await prisma.amenity.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });
  res.json(amenities);
});

contentRouter.get("/faqs", async (_req, res) => {
  const faqs = await prisma.faq.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });
  res.json(faqs);
});

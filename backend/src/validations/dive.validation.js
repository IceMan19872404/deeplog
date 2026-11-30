const { z } = require("zod");
const { positiveIdString } = require("./common.validation");

const suitTypes = ["wetsuit", "drysuit", "shorty", "none"];
const cylinderMaterials = ["steel", "aluminum"];
const waterTypes = ["salt", "fresh"];
const currentStrengths = ["none", "light", "moderate", "strong"];
const entryTypes = ["shore", "boat", "other"];
const gasTypes = ["air", "nitrox"];

function isValidDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isNotFutureDate(value) {
  // The server cannot know the diver's time zone. Accept any date that is
  // already "today" somewhere on Earth (UTC+14), so a dive logged just after
  // local midnight east of UTC is not rejected as a future dive.
  const latestToday = new Date(Date.now() + 14 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return value <= latestToday;
}

const diveDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format")
  .refine(isValidDate, "Date is not valid")
  .refine(isNotFutureDate, "Date cannot be in the future");

const createDiveSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    date: diveDateSchema,
    durationMinutes: z.number().int().min(1).max(300),
    maxDepthMeters: z
      .number()
      .positive()
      .max(150)
      .multipleOf(0.01, "Depth can have at most two decimal places"),
    ballastKg: z
      .number()
      .min(0)
      .max(20)
      .multipleOf(0.01, "Ballast can have at most two decimal places")
      .optional(),
    equipmentOwnership: z.enum(["owned", "rented"]).optional(),
    suitType: z.enum(suitTypes).optional(),
    suitThicknessMm: z.number().min(0).max(15).multipleOf(0.1).optional(),
    cylinderMaterial: z.enum(cylinderMaterials).optional(),
    cylinderVolumeLiters: z.number().min(3).max(20).multipleOf(0.1).optional(),
    waterType: z.enum(waterTypes).optional(),
    buddies: z
      .array(z.string().trim().min(2).max(80))
      .max(10)
      .default([]),
    diveCenter: z.string().trim().max(120).optional(),
    latitude: z.number().min(-90).max(90).multipleOf(0.00001).optional(),
    longitude: z.number().min(-180).max(180).multipleOf(0.00001).optional(),
    locationPrecision: z.enum(["exact", "approximate"]).optional(),
    comments: z.string().trim().max(5000).optional(),
    // Conditions and gas (TD-046), all optional.
    entryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Entry time must use HH:MM format").optional(),
    waterTemperatureC: z.number().min(-2).max(40).multipleOf(0.1).optional(),
    airTemperatureC: z.number().min(-40).max(55).multipleOf(0.1).optional(),
    visibilityMeters: z.number().min(0).max(100).multipleOf(0.1).optional(),
    currentStrength: z.enum(currentStrengths).optional(),
    entryType: z.enum(entryTypes).optional(),
    startPressureBar: z.number().int().min(50).max(350).optional(),
    endPressureBar: z.number().int().min(0).max(350).optional(),
    gasType: z.enum(gasTypes).optional(),
    oxygenPercent: z.number().int().min(21).max(40).optional(),
    averageDepthMeters: z
      .number()
      .positive()
      .max(150)
      .multipleOf(0.01, "Average depth can have at most two decimal places")
      .optional()
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path, message) => context.addIssue({ code: "custom", path: [path], message });
    const hasStart = value.startPressureBar !== undefined;
    const hasEnd = value.endPressureBar !== undefined;
    if (hasStart !== hasEnd) {
      issue(hasStart ? "endPressureBar" : "startPressureBar", "Start and end pressures must be provided together");
    } else if (hasStart && value.endPressureBar >= value.startPressureBar) {
      issue("endPressureBar", "End pressure must be lower than start pressure");
    }
    if (value.gasType === "nitrox" && value.oxygenPercent === undefined) {
      issue("oxygenPercent", "Nitrox requires the oxygen percentage");
    }
    if (value.gasType !== "nitrox" && value.oxygenPercent !== undefined) {
      issue("oxygenPercent", "Oxygen percentage is only allowed with nitrox");
    }
    if (value.averageDepthMeters !== undefined && value.averageDepthMeters > value.maxDepthMeters) {
      issue("averageDepthMeters", "Average depth cannot exceed maximum depth");
    }
  })
  .superRefine((value, context) => {
    const provided = [value.latitude, value.longitude, value.locationPrecision]
      .filter((item) => item !== undefined).length;
    if (provided !== 0 && provided !== 3) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["latitude"],
        message: "Latitude, longitude and locationPrecision must be provided together"
      });
    }
  });

const updateDiveSchema = createDiveSchema;

const diveId = positiveIdString("Dive ID must be a positive integer");

const diveIdSchema = z.object({ diveId }).strict();

const divePhotoIdSchema = z
  .object({
    diveId,
    photoId: positiveIdString("Photo ID must be a positive integer")
  })
  .strict();

const listDivesSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    dateFrom: diveDateSchema.optional(),
    dateTo: diveDateSchema.optional(),
    diveCenter: z.string().trim().min(1).max(120).optional(),
    minDepth: z.coerce.number().positive().max(150).optional(),
    maxDepth: z.coerce.number().positive().max(150).optional()
  })
  .strict()
  .refine(
    (query) => !query.dateFrom || !query.dateTo || query.dateFrom <= query.dateTo,
    {
      message: "dateFrom cannot be after dateTo",
      path: ["dateFrom"]
    }
  )
  .refine(
    (query) =>
      query.minDepth === undefined ||
      query.maxDepth === undefined ||
      query.minDepth <= query.maxDepth,
    {
      message: "minDepth cannot be greater than maxDepth",
      path: ["minDepth"]
    }
  );

const configurationMemorySchema = z.object({
  waterType: z.enum(waterTypes).optional(),
  suitType: z.enum(suitTypes).optional(),
  suitThicknessMm: z.coerce.number().min(0).max(15).multipleOf(0.1).optional(),
  cylinderMaterial: z.enum(cylinderMaterials).optional(),
  cylinderVolumeLiters: z.coerce.number().min(3).max(20).multipleOf(0.1).optional(),
  excludeDiveId: z.coerce.number().int().positive().optional()
}).strict().refine((value) => Object.keys(value).some((key) => key !== "excludeDiveId"), {
  message: "At least one configuration field is required"
});

module.exports = {
  createDiveSchema,
  updateDiveSchema,
  diveIdSchema,
  divePhotoIdSchema,
  listDivesSchema,
  configurationMemorySchema
};

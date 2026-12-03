import { MAX_VIDEO_SECONDS, VIDEO_TIME_PATTERN } from "@/lib/video-data";
import { ICON_NAMES } from "@/components/ui/Icon";
import { LOGO_GUIDANCE } from "@/lib/page-logo";
import { NextRequest, NextResponse } from "next/server";
import {
  SECTION_DEFS,
  COMMON_SECTION_FIELDS,
  PAGE_CONTENT_FIELDS,
  type SectionFieldDef,
} from "@/lib/template-registry";

type JsonSchema = {
  type?: string;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  minLength?: number;
  maxItems?: number;
  minItems?: number;
  enum?: readonly (string | number)[];
  format?: string;
  additionalProperties?: false;
  pattern?: string;
  const?: string;
  not?: JsonSchema;
  anyOf?: JsonSchema[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
};

/** Convert our internal SectionFieldDef to a standard JSON Schema object. */
function fieldToJsonSchema(field: SectionFieldDef): JsonSchema {
  const base: JsonSchema = { type: "string" };
  switch (field.type) {
    case "video-time":
      delete base.type;
      base.anyOf = [{ type: "integer", minimum: 0, maximum: MAX_VIDEO_SECONDS }, { type: "string", pattern: VIDEO_TIME_PATTERN }];
      base.description = field.description;
      break;
    case "string":
    case "url":
    case "markdown":
      base.type = "string";
      if (field.type === "url") base.description = `(URL) ${field.description}`;
      else if (field.type === "markdown") base.description = `(Markdown) ${field.description}`;
      else base.description = field.description;
      break;
    case "boolean":
      base.type = "boolean";
      base.description = field.description;
      break;
    case "number":
    case "integer":
      base.type = field.type;
      base.description = field.description;
      break;
    case "array":
      base.type = "array";
      base.description = field.description;
      if (field.valueItems) base.items = fieldToJsonSchema({ ...field.valueItems, name: "", required: false });
      if (field.items && field.items.length > 0) {
        const props: Record<string, JsonSchema> = {};
        const req: string[] = [];
        for (const item of field.items) {
          props[item.name] = fieldToJsonSchema(item);
          if (item.required) req.push(item.name);
        }
        base.items = { type: "object", properties: props, ...(req.length > 0 ? { required: req } : {}) };
        if (field.itemNot) base.items.not = field.itemNot;
        if (field.allowStringItems) base.items = { anyOf: [{ type: "string" }, base.items] };
      }
      break;
    case "object":
      base.type = "object";
      base.description = field.description;
      if (field.fields && field.fields.length > 0) {
        const props: Record<string, JsonSchema> = {};
        const req: string[] = [];
        for (const sub of field.fields) {
          props[sub.name] = fieldToJsonSchema(sub);
          if (sub.required) req.push(sub.name);
        }
        base.properties = props;
        if (req.length > 0) base.required = req;
      }
      break;
  }
  for (const key of ["maxLength", "minLength", "maxItems", "minItems", "minimum", "maximum"] as const) if (field[key] !== undefined) base[key] = field[key];
  if (field.enum) base.enum = field.enum;
  if (field.pattern) base.pattern = field.pattern;
  if (field.format) base.format = field.format;
  if (field.additionalProperties === false) base.additionalProperties = false;
  return base;
}

// GET /api/v1/sections
export async function GET(request: NextRequest) {
  const format = request.nextUrl.searchParams.get("format");

  const types = request.nextUrl.searchParams.get("type")?.split(",").map(type => type.trim());
  const enriched = SECTION_DEFS.filter(section => !types || types.includes(section.type)).map((s) => ({
    ...s,
    fields: [...COMMON_SECTION_FIELDS, ...s.fields],
  }));

  const recovery = types && enriched.length === 0 ? { total: 0, validTypes: SECTION_DEFS.map(section => section.type) } : {};

  if (format === "jsonschema") {
    const schemas: Record<string, unknown> = {};
    for (const s of enriched) {
      const props: Record<string, JsonSchema> = {};
      const required: string[] = [];
      for (const f of s.fields) {
        props[f.name] = fieldToJsonSchema(f);
        if (f.required) required.push(f.name);
      }
      const { properties: dataProperties, ...dataSchema } = s.dataSchema ?? {};
      schemas[s.type] = {
        type: "object",
        description: s.description,
        properties: { ...props, ...dataProperties },
        ...(required.length > 0 ? { required } : {}),
        ...dataSchema,
      };
    }
    return NextResponse.json({ ...recovery, icons: ICON_NAMES, logoGuidance: LOGO_GUIDANCE, $schema: "https://json-schema.org/draft/2020-12/schema", pageContentFields: Object.fromEntries(PAGE_CONTENT_FIELDS.map(field => [field.name, fieldToJsonSchema(field)])), sections: schemas });
  }

  return NextResponse.json({
    icons: ICON_NAMES, logoGuidance: LOGO_GUIDANCE,
    ...recovery,
    pageContentFields: PAGE_CONTENT_FIELDS,
    sections: enriched,
    total: enriched.length,
  });
}

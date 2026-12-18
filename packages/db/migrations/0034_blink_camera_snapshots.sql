CREATE TABLE "blink_cameras" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"blink_id" bigint NOT NULL,
	"network_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"product_type" text NOT NULL,
	"name" text NOT NULL,
	"bambu_printer_id" uuid,
	"interval_min" smallint DEFAULT 10 NOT NULL,
	"on_battery" boolean,
	"battery" text,
	"missing" boolean DEFAULT false NOT NULL,
	"snap_requested_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"last_snap_at" timestamp with time zone,
	"last_error" text,
	"latest_image_key" text,
	"latest_thumb_key" text,
	"latest_width" integer,
	"latest_height" integer,
	CONSTRAINT "blink_cameras_bambu_printer_id_unique" UNIQUE("bambu_printer_id")
);
--> statement-breakpoint
CREATE TABLE "blink_connection" (
	"id" text PRIMARY KEY NOT NULL,
	"generation" uuid DEFAULT gen_random_uuid() NOT NULL,
	"hardware_id" text NOT NULL,
	"account_id" bigint NOT NULL,
	"tier" text NOT NULL,
	"credentials" text,
	"status" text DEFAULT 'ok' NOT NULL,
	"last_error" text,
	"status_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_camera_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bambu_printer_id" uuid,
	"printer_name" text NOT NULL,
	"job_key" text NOT NULL,
	"job_name" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_state" text,
	"print_run_id" uuid
);
--> statement-breakpoint
CREATE TABLE "print_camera_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"moment" text NOT NULL,
	"progress" smallint,
	"image_key" text NOT NULL,
	"thumb_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"byte_size" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blink_cameras" ADD CONSTRAINT "blink_cameras_bambu_printer_id_bambu_cloud_printers_id_fk" FOREIGN KEY ("bambu_printer_id") REFERENCES "public"."bambu_cloud_printers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_camera_jobs" ADD CONSTRAINT "print_camera_jobs_bambu_printer_id_bambu_cloud_printers_id_fk" FOREIGN KEY ("bambu_printer_id") REFERENCES "public"."bambu_cloud_printers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_camera_jobs" ADD CONSTRAINT "print_camera_jobs_print_run_id_print_runs_id_fk" FOREIGN KEY ("print_run_id") REFERENCES "public"."print_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_camera_snapshots" ADD CONSTRAINT "print_camera_snapshots_job_id_print_camera_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."print_camera_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "blink_cameras_device_idx" ON "blink_cameras" USING btree ("network_id","blink_id");--> statement-breakpoint
CREATE UNIQUE INDEX "print_camera_jobs_open_idx" ON "print_camera_jobs" USING btree ("bambu_printer_id") WHERE "print_camera_jobs"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "print_camera_jobs_started_idx" ON "print_camera_jobs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "print_camera_jobs_print_idx" ON "print_camera_jobs" USING btree ("print_run_id");--> statement-breakpoint
CREATE INDEX "print_camera_snapshots_job_idx" ON "print_camera_snapshots" USING btree ("job_id","taken_at");
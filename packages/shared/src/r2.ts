import { FILE_URL_TTL_SECONDS, type FileMetadata } from "./files";

function config() {
	const accountId = process.env.R2_ACCOUNT_ID;
	const accessKeyId = process.env.R2_ACCESS_KEY_ID;
	const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
	const bucket = process.env.R2_BUCKET;
	if (!accountId || !accessKeyId || !secretAccessKey || !bucket)
		throw new Error("R2 storage is not configured");
	return { accountId, accessKeyId, secretAccessKey, bucket };
}

let client: Promise<import("@aws-sdk/client-s3").S3Client> | undefined;
const s3 = () => {
	client ??= import("@aws-sdk/client-s3").then(({ S3Client }) => {
		const c = config();
		return new S3Client({
			region: "auto",
			endpoint: `https://${c.accountId}.r2.cloudflarestorage.com`,
			credentials: {
				accessKeyId: c.accessKeyId,
				secretAccessKey: c.secretAccessKey,
			},
		});
	});
	return client;
};
const sdk = () => import("@aws-sdk/client-s3");
const presigner = () => import("@aws-sdk/s3-request-presigner");

export type Head = { size: number; type: string };

export async function headFile(key: string): Promise<Head> {
	const { HeadObjectCommand } = await sdk();
	const { ContentLength, ContentType } = await (await s3()).send(
		new HeadObjectCommand({ Bucket: config().bucket, Key: key }),
	);
	return { size: Number(ContentLength ?? 0), type: ContentType ?? "" };
}

export async function deleteFile(key: string) {
	const { DeleteObjectCommand } = await sdk();
	await (await s3()).send(
		new DeleteObjectCommand({ Bucket: config().bucket, Key: key }),
	);
}

export type DeleteFilesResult = { deleted: string[]; failed: string[] };

export async function deleteFiles(keys: string[]): Promise<DeleteFilesResult> {
	if (keys.length === 0) return { deleted: [], failed: [] };
	const { DeleteObjectsCommand } = await sdk();
	const deleted = new Set<string>();
	const failed = new Set<string>();
	for (let i = 0; i < keys.length; i += 1000) {
		const batch = keys.slice(i, i + 1000);
		try {
			const res = await (await s3()).send(
				new DeleteObjectsCommand({
					Bucket: config().bucket,
					Delete: {
						Objects: batch.map((Key) => ({ Key })),
						Quiet: true,
					},
				}),
			);
			for (const error of res.Errors ?? []) {
				if (error.Key) failed.add(error.Key);
			}
			for (const key of batch) if (!failed.has(key)) deleted.add(key);
		} catch (error) {
			console.error("batch R2 delete failed", error);
			for (const key of batch) failed.add(key);
		}
	}
	return { deleted: [...deleted], failed: [...failed] };
}

export async function listFiles(prefix: string) {
	const { ListObjectsV2Command } = await sdk();
	const files: { key: string; size: number; at: string }[] = [];
	let token: string | undefined;
	do {
		const page = await (await s3()).send(
			new ListObjectsV2Command({
				Bucket: config().bucket,
				Prefix: prefix,
				ContinuationToken: token,
			}),
		);
		for (const o of page.Contents ?? [])
			if (o.Key)
				files.push({
					key: o.Key,
					size: o.Size ?? 0,
					at: o.LastModified?.toISOString() ?? "",
				});
		token = page.NextContinuationToken;
	} while (token);
	return files.sort((a, b) => a.at.localeCompare(b.at));
}

export async function deletePrefix(prefix: string) {
	return deleteFiles((await listFiles(prefix)).map((f) => f.key));
}

export async function presignUpload(key: string, meta: FileMetadata) {
	const [{ PutObjectCommand }, { getSignedUrl }] = await Promise.all([
		sdk(),
		presigner(),
	]);
	return getSignedUrl(
		await s3(),
		new PutObjectCommand({
			Bucket: config().bucket,
			Key: key,
			ContentLength: meta.size,
			ContentType: meta.type,
		}),
		{
			expiresIn: 60,
			// Sign type and length so callers can't swap them.
			signableHeaders: new Set(["content-length", "content-type"]),
		},
	);
}

function disposition(name: string, inline = false) {
	return `${inline ? "inline" : "attachment"}; filename="${name.replace(/["\\\r\n]/g, "_")}"`;
}

const MAX_PRESIGN_SECONDS = 7 * 24 * 60 * 60;

export async function presignDownload(
	key: string,
	name: string,
	expiresIn = FILE_URL_TTL_SECONDS,
	inline = false,
) {
	const [{ GetObjectCommand }, { getSignedUrl }] = await Promise.all([
		sdk(),
		presigner(),
	]);
	return getSignedUrl(
		await s3(),
		new GetObjectCommand({
			Bucket: config().bucket,
			Key: key,
			ResponseContentDisposition: disposition(name, inline),
			ResponseCacheControl: `private, max-age=${expiresIn}`,
		}),
		// Window-aligned signing keeps URLs cache-stable; SigV4 caps at 7 days.
		// shortcut: long links aren't cache-stable, fine while only the agent asks.
		expiresIn * 2 <= MAX_PRESIGN_SECONDS
			? {
					signingDate: new Date(
						Math.floor(Date.now() / (expiresIn * 1000)) * expiresIn * 1000,
					),
					expiresIn: expiresIn * 2,
				}
			: { expiresIn: Math.min(expiresIn, MAX_PRESIGN_SECONDS) },
	);
}

export async function putFile(key: string, bytes: Uint8Array, type: string) {
	const { PutObjectCommand } = await sdk();
	await (await s3()).send(
		new PutObjectCommand({
			Bucket: config().bucket,
			Key: key,
			Body: bytes,
			ContentType: type,
		}),
	);
}

export async function getText(key: string) {
	const { GetObjectCommand } = await sdk();
	const res = await (await s3()).send(
		new GetObjectCommand({ Bucket: config().bucket, Key: key }),
	);
	return (await res.Body?.transformToString("utf-8")) ?? "";
}

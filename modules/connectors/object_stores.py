# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Object storage that speaks the S3 protocol: Google Cloud Storage, Cloudflare R2 and Oracle Cloud Storage."""

from contextgw.connectors.s3 import S3Connector


class GoogleStorageConnector(S3Connector):
    """Objects of a Google Cloud Storage bucket, through its S3-compatible API and an HMAC key."""

    name = "google-storage"

    def __init__(self, bucket: str, access_key: str, secret_key: str, prefix: str = "", **options):
        super().__init__(
            bucket,
            access_key,
            secret_key,
            prefix=prefix,
            region="auto",
            endpoint="https://storage.googleapis.com",
            **options,
        )


class R2Connector(S3Connector):
    """Objects of a Cloudflare R2 bucket."""

    name = "r2"

    def __init__(self, account_id: str, bucket: str, access_key: str, secret_key: str, prefix: str = "", **options):
        super().__init__(
            bucket,
            access_key,
            secret_key,
            prefix=prefix,
            region="auto",
            endpoint=f"https://{account_id}.r2.cloudflarestorage.com",
            **options,
        )


class OracleStorageConnector(S3Connector):
    """Objects of an Oracle Cloud Infrastructure Object Storage bucket, through its S3-compatible API."""

    name = "oracle-storage"

    def __init__(
        self, namespace: str, region: str, bucket: str, access_key: str, secret_key: str, prefix: str = "", **options
    ):
        super().__init__(
            bucket,
            access_key,
            secret_key,
            prefix=prefix,
            region=region,
            endpoint=f"https://{namespace}.compat.objectstorage.{region}.oraclecloud.com",
            **options,
        )

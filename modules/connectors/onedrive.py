# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""OneDrive files through Microsoft Graph."""

from contextgw.connectors.sharepoint import SharePointConnector


class OneDriveConnector(SharePointConnector):
    """Files in one person's OneDrive, or in a drive named by its id, keeping each file's permissions."""

    name = "onedrive"

    def __init__(
        self,
        tenant: str | None = None,
        client_id: str | None = None,
        client_secret: str | None = None,
        user: str | None = None,
        drive: str | None = None,
        **options,
    ):
        if bool(user) == bool(drive):
            raise ValueError("onedrive needs exactly one of user or drive")
        super().__init__(tenant, client_id, client_secret, drive=drive, user=user, **options)

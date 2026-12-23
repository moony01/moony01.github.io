---
layout: page
title: PLOZEN Analytics
description: "An owner-operated Google Workspace CLI workflow for finding, inspecting, uploading and updating Google Drive files."
permalink: /workspace-cli/
hide_subpage_hero: true
disable_ads: true
---

<section lang="en" markdown="1">

## Purpose

PLOZEN Analytics is an owner-operated workflow that uses Google Workspace CLI (`gwscli`) locally on Linux to carry out Google Drive tasks requested by the account owner. It helps the owner find and manage Drive files and upload or update DOCX documents.

<p><a class="hero-cta" href="/privacy/">Privacy Policy / 개인정보처리방침 &rarr;</a></p>

## What it does

- Finds Drive files and checks for duplicates.
- Inspects file names, IDs and metadata, and verifies downloaded-file hashes.
- Uploads DOCX documents or updates files that the app can access.

## Google Drive permissions

The current connection has been granted these three permissions:

- `drive.file` allows reading, creating, changing and deleting specific files the app can access.
- `drive.metadata.readonly` allows reading Drive file metadata, such as file names and IDs.
- `drive.readonly` allows viewing and downloading all files in the account's Google Drive.

The [Privacy Policy](/privacy/) explains how this workflow handles Google data and how the account owner can revoke access or request deletion.

</section>

<section lang="ko" markdown="1">

## 서비스 목적

PLOZEN Analytics는 운영자가 Linux에서 Google Workspace CLI(`gwscli`)를 사용해 계정 소유자가 요청한 Google Drive 작업을 수행하는 워크플로입니다. Drive 파일을 찾고 관리하며 DOCX 문서를 업로드하거나 갱신할 때 사용합니다.

## 할 수 있는 작업

- Drive 파일을 찾고 중복 여부를 확인합니다.
- 파일명·ID·메타데이터를 확인하고 다운로드한 파일의 해시를 검증합니다.
- DOCX 문서를 업로드하거나 앱이 접근할 수 있는 파일을 갱신합니다.

## Google Drive 권한

현재 연결에 승인된 권한은 다음 세 가지입니다.

- `drive.file`: 앱이 접근할 수 있는 특정 파일을 읽고, 만들고, 수정하고, 삭제할 수 있습니다.
- `drive.metadata.readonly`: 파일명과 ID 등 Drive 파일의 메타데이터를 읽을 수 있습니다.
- `drive.readonly`: 계정의 모든 Google Drive 파일을 보고 다운로드할 수 있습니다.

Google 데이터 처리와 접근 권한 취소, 삭제 요청 방법은 [개인정보처리방침](/privacy/)에서 확인할 수 있습니다.

</section>

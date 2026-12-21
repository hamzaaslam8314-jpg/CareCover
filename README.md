# CareCover — Employee Medical Insurance Portal

An independent employee medical insurance registration and HR management portal built with **TanStack Start**, **React**, **Tailwind CSS**, **Firebase Authentication**, and **Cloud Firestore**.

## Features

- **Token-gated Employee Registration (`/register/$token`)**: Employees submit personal and family details, CNICs, and marriage/birth certificates with automatic eligibility rule validation.
- **HR Review & Lifecycle Management (`/dashboard`, `/employees`)**: Approve, return for correction, reject, edit, add mid-year dependents, or mark employees as left with daily pro-rated premium and refund calculations.
- **Configurable Rules & Premiums (`/premiums`, `/settings`)**: Configure policy year dates, relation types, annual rates, age limits, CNIC rules, and insurer Excel column layouts.
- **Insurer Reports & Local Archive (`/reports`)**: Export Addition and Deletion `.xlsx` schedules and complete archive workbooks.
- **Role-Based Access & Audit Trail (`/users`, `/activity`)**: Google Sign-In with Admin/HR role assignment and immutable activity logs.

## Development

```sh
npm install
npm run dev
```

## Verification

```sh
npx tsc --noEmit
npm test
npm run lint
npm run build
```

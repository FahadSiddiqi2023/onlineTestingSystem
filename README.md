# MCQs-Based Online Testing System

A professional, responsive MCQ testing website for **Threshold Collegiate** with separate public pages and role-based dashboards.

## Features

- Separate landing, signup, and login pages
- Student dashboard with instructions, timer-based one-question flow, and result screen
- Pass/fail status with certificate print/download (save as PDF using browser print)
- Student attempt history records
- Admin panel for:
  - test structure (time, total MCQs, pass percentage, marks, course)
  - MCQ add/edit/delete
  - complete result records and CSV export
- Persistent JSON datastore for users, attempts, questions, and configuration

## Run

```bash
node server.js
```

Open: `http://localhost:3000`

## Pages

- `/index.html` - Landing page
- `/signup.html` - Student signup
- `/login.html` - Login page
- `/student.html` - Student dashboard
- `/admin.html` - Admin panel

## Admin login

- Email: `admin@mcq.local`
- Password: `admin123`

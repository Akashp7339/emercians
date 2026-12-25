# Emercians setup (works from a phone browser, about 30 minutes)

## 1. Create the backend
1. Sign up at supabase.com and create a new project (free). Choose a region in India (Mumbai) if offered.
2. Open **SQL Editor**, paste all of `setup.sql`, press **Run**. Run it once only.

## 2. Turn on Gmail OTP
1. Make a new Gmail account for the app, switch on 2-Step Verification, then create an **App password** in the Google account settings.
2. Supabase > **Authentication > SMTP settings** (under Emails): enable custom SMTP.
   Host `smtp.gmail.com`, port `465`, username = that Gmail, password = the app password, sender name `Emercians`.
3. **Authentication > Sign In / Providers > Email**: enabled, **Confirm email ON**, OTP length **6**.
4. **Authentication > Email templates**: in both **Confirm signup** and **Reset password**, replace the body with
   `<h2>Emercians</h2><p>Your code is <b>{{ .Token }}</b></p>`
5. **Authentication > Rate limits**: emails per hour starts at 30. Raise it before the whole college signs up (Gmail allows only a few hundred a day).

## 3. Connect the app
Supabase > **Project Settings > API**: copy the Project URL and the **anon / publishable** key into `config.js`.
Never put the `service_role` or secret key in any of these files.

## 4. Put it online
1. On github.com create a repository named `emercians` and upload every file (**Add file > Upload files**).
2. Repository **Settings > Pages**: Deploy from branch `main`, folder `/ (root)`.
3. Your app is at `https://YOURNAME.github.io/emercians/`. In Chrome use **Add to Home screen**.

## 5. Make yourself the admin
1. Sign up in the app and enter the OTP.
2. In Supabase SQL Editor run (with your username):
   `update profiles set role='admin', status='approved', register_verified=true where username='YOUR_USERNAME';`
3. Admin panel: `.../emercians/admin.html` (also under Profile > Settings).

## News and alerts
Admin > **News**: write a headline and send. Every approved student gets an in-app alert. Students tap **Turn on news alerts** once. Alerts do not reach a fully closed app.

## 6. Before inviting students
- Admin > **Register list**: paste the college register numbers.
- Admin > **Students**: approve each registration. Check the person really owns the number, since a classmate could type someone else's.
- Test with two phones: sign up, follow, post, Check-in, chat, voice message, audio and video call, event upload.
- Get the college's permission, and tell students the admin can see their name, Gmail and register number.

## Limits to know
- **Free plan:** 500 MB database, 1 GB files, 5 GB traffic a month, 50 MB per upload. The project pauses after a week without use. A whole college sharing video will outgrow this; Supabase Pro removes the pause and raises limits.
- **Notifications** arrive while the app is open (or recently in the background). Push to a closed app is not built.
- **Calls** are one-to-one and need the app open. On some mobile networks they need a TURN server (add it in `config.js`).
- **Music** is an audio file the student picks; there is no built-in song library.
- Expired Check-ins are hidden, but their files stay in storage until removed in Supabase > Storage.
- Reports: admins cannot read private chats; they see a message only when a student reports it (double-tap a message).

## Chat gesture
Double-tap a chat message to delete your own or report someone else's.

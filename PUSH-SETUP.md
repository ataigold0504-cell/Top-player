# התראות אימון גם כשהאפליקציה סגורה — מצב והשלמה

## מה כבר עובד בקוד
- מפתח VAPID ציבורי מוכנס לאתר (נוצר ב-28 בדצמבר 2026 בפרויקט top-player-9180a). רישום מנוי FCM פעיל.
- אחרי אישור התראות, המנוי נשמר ב-Firestore באוסף `pushSubscriptions`: טוקן, ימי אימון, שעה ואזור זמן, בלי אימייל.
- כללי Firestore ב-`firestore.rules`: משתמש מחובר כותב רק את המנוי שלו, ואף אחד לא קורא מנויים מהאתר.
- שולח חינמי בלי Blaze: GitHub Actions כל 5 דקות (`.github/workflows/push-reminders.yml`) מריץ `scripts/send-push.mjs`, ששולח "היום יש לך אימון! היכנס כדי להתחיל!" למי שיום האימון והשעה שלו הגיעו, עם לחיצה שפותחת את האימון של היום. מנוי שכבר קיבל היום לא מקבל שוב, וטוקן מת נמחק.
- עד שהשולח מופעל, התזכורת המקומית היא הגיבוי כשהאתר פתוח או ברקע.

## מה עדיין חסר (פעם אחת, בלי סיסמאות בצ'אט)
1. **Firestore פעיל + כללים**: בקונסולת Firebase של Top Player ← Firestore Database ← Create database (אם עוד אין) ← לשונית Rules ← להדביק את התוכן של `firestore.rules` ← Publish.
2. **מפתח שולח כ-Secret בגיטהאב**: בקונסולת Firebase ← גלגל שיניים ← Project settings ← Service accounts ← Generate new private key. הקובץ שיורד הוא סודי: לא לשלוח בצ'אט ולא להעלות לקוד. במאגר GitHub של Top-player ← Settings ← Secrets and variables ← Actions ← New repository secret ← שם: `FIREBASE_SERVICE_ACCOUNT_JSON`, ערך: תוכן קובץ ה-JSON כולו.
3. אחרי זה אפשר להריץ בדיקה: במאגר ← Actions ← Top Player push reminders ← Run workflow עם Dry run מסומן, ולראות כמה מנויים רשומים ומי אמור לקבל. בלי הסימון זה שולח באמת למי שמגיע לו עכשיו.

## מגבלות בכנות
- GitHub Actions מתוזמן יכול להתעכב כמה דקות, אז ההתראה עלולה להגיע דקות ספורות אחרי השעה שנבחרה.
- בלי שני הצעדים למעלה אין שליחה כשהאפליקציה סגורה לגמרי; הרישום באתר והתזכורת המקומית עובדים בכל מקרה.
- באייפון התראות push לאתר עובדות רק כשהאתר מותקן על מסך הבית ואושרו התראות.

## הערה על קובץ ה-workflow
חיבור הגיטהאב של שמוליק לא מורשה ליצור קבצים בתיקיית `.github/workflows`, אז הקובץ שמור במאגר בשם `push-reminders-workflow.yml.txt`. כדי להפעיל: במאגר GitHub ← Add file ← Create new file ← שם הקובץ `.github/workflows/push-reminders.yml` ← להדביק את התוכן מהקובץ `push-reminders-workflow.yml.txt` ← Commit.

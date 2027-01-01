/**
 * Static portal configuration.
 * Replace the university/college placeholders and fill the FIREBASE config
 * before connecting the portal to a live Firebase project.
 */

export const UNIVERSITY_INFO = Object.freeze({
  university: 'كلية الامام الكاظم',
  college: 'اقسام النجف الأشرف',
  department: 'قسم هندسة تقنيات الحاسوب',
  academicYear: 'العام الدراسي 2026 / 2027',
  reportTitle: 'موقع حجوزات البحوث والتقارير',
});

export const FIREBASE = Object.freeze({
  apiKey: 'AIzaSyCoslpyC85GPPOYhvzVbEgVZR2milez6eo',
  authDomain: 'research-booking.firebaseapp.com',
  databaseURL: 'https://research-booking-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'research-booking',
  storageBucket: 'research-booking.firebasestorage.app',
  messagingSenderId: '334491886086',
  appId: '1:334491886086:web:d04fbd752d9607f447d987',
});
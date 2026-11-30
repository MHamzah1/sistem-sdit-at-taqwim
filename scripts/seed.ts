import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, type Transaction } from "../src/db/client";
import * as s from "../src/db/schema";
import { ACCESS_TOKEN_TTL_MS } from "../server/guardianAccess";
import { normalizePhone } from "../server/business";
import { hashPassword, roleGrants, tokenHash } from "../server/security";

type FamilyInput = {
  key: string;
  kk: string;
  address: {
    street: string;
    rt: string;
    rw: string;
    hamlet: string;
    village: string;
    district: string;
    regency: string;
    province: string;
    postalCode: string;
    transportationType: string;
    distanceToSchool: string;
    travelTimeMinutes: number;
  };
  father: {
    fullName: string;
    nik: string;
    birthPlace: string;
    birthDate: string;
    birthYear: number;
    education: string;
    occupation: string;
    institutionName: string;
    monthlyIncomeRange: string;
    phone: string;
    email: string;
  };
  mother: {
    fullName: string;
    nik: string;
    birthPlace: string;
    birthDate: string;
    birthYear: number;
    education: string;
    occupation: string;
    institutionName: string;
    monthlyIncomeRange: string;
    phone: string;
    email: string;
  };
  primaryParent: "FATHER" | "MOTHER";
};

type StudentSeed = {
  nis: string;
  nisn: string;
  nik: string;
  birthCertificateNumber: string;
  name: string;
  nickname: string;
  gender: "L" | "P";
  birthPlace: string;
  birthDate: string;
  birthOrder: number;
  siblingCount: number;
  dailyLanguage: string;
  className: string;
  entryGrade: number;
  enrolledOn: string;
  previousSchoolName: string;
  previousSchoolNpsn: string;
  previousSchoolAddress: string;
  bloodType: "A" | "B" | "AB" | "O";
  medicalHistory: string;
  foodAllergies: string;
  drugAllergies: string;
  heightCm: string;
  weightKg: string;
  headCircumferenceCm: string;
  familyKey: string;
  guardianName: string;
  scenarios: ("P" | "PT" | "PV" | "U")[];
  characteristicAnswers: [string, string, string, string];
  aid?: {
    aidType: string;
    aidNumber: string;
    aidSource: string;
    amount: number;
    notes: string;
  };
};

const FAMILIES: FamilyInput[] = [
  {
    key: "pratama",
    kk: "3216021004150001",
    address: {
      street: "Jl. Raya Babelan Indah Blok C4 No. 12",
      rt: "004",
      rw: "009",
      hamlet: "Pondok Ungu Permai",
      village: "Bahagia",
      district: "Babelan",
      regency: "Kab. Bekasi",
      province: "Jawa Barat",
      postalCode: "17610",
      transportationType: "SEPEDA_MOTOR",
      distanceToSchool: "2.4",
      travelTimeMinutes: 12,
    },
    father: {
      fullName: "Hendra Pratama, S.T.",
      nik: "3216021405850001",
      birthPlace: "Bekasi",
      birthDate: "1985-05-14",
      birthYear: 1985,
      education: "S1",
      occupation: "KARYAWAN_SWASTA",
      institutionName: "PT Astra Otoparts Tbk",
      monthlyIncomeRange: "RP_5_JT_SD_20_JT",
      phone: "6281211112222",
      email: "hendra.pratama@contoh.id",
    },
    mother: {
      fullName: "Dewi Anggraini, S.Pd.",
      nik: "3216025208870002",
      birthPlace: "Bandung",
      birthDate: "1987-08-12",
      birthYear: 1987,
      education: "S1",
      occupation: "GURU_DOSEN",
      institutionName: "TK Islam Al-Ikhlas Bekasi",
      monthlyIncomeRange: "RP_2_JT_SD_5_JT",
      phone: "6281211112223",
      email: "dewi.anggraini@contoh.id",
    },
    primaryParent: "FATHER",
  },
  {
    key: "kusuma",
    kk: "3216022108140002",
    address: {
      street: "Perumahan Taman Kebalen Blok D2 No. 8",
      rt: "002",
      rw: "005",
      hamlet: "Kebalen",
      village: "Kebalen",
      district: "Babelan",
      regency: "Kab. Bekasi",
      province: "Jawa Barat",
      postalCode: "17610",
      transportationType: "ANTAR_JEMPUT",
      distanceToSchool: "3.1",
      travelTimeMinutes: 15,
    },
    father: {
      fullName: "Arif Kusuma Wijaya, S.E.",
      nik: "3216020903840003",
      birthPlace: "Jakarta",
      birthDate: "1984-03-09",
      birthYear: 1984,
      education: "S1",
      occupation: "WIRASWASTA",
      institutionName: "CV Kusuma Niaga Mandiri",
      monthlyIncomeRange: "RP_5_JT_SD_20_JT",
      phone: "6281233334445",
      email: "arif.kusuma@contoh.id",
    },
    mother: {
      fullName: "Rina Kusuma, S.Kom.",
      nik: "3216026107860004",
      birthPlace: "Bogor",
      birthDate: "1986-07-21",
      birthYear: 1986,
      education: "S1",
      occupation: "KARYAWAN_SWASTA",
      institutionName: "Bank Syariah Mandiri Cabang Bekasi",
      monthlyIncomeRange: "RP_5_JT_SD_20_JT",
      phone: "6281233334444",
      email: "rina.kusuma@contoh.id",
    },
    primaryParent: "MOTHER",
  },
  {
    key: "sutrisno",
    kk: "3216020511160003",
    address: {
      street: "Jl. KH. Noer Ali Kampung Pengarengan No. 27",
      rt: "001",
      rw: "003",
      hamlet: "Pengarengan",
      village: "Babelan Kota",
      district: "Babelan",
      regency: "Kab. Bekasi",
      province: "Jawa Barat",
      postalCode: "17610",
      transportationType: "JALAN_KAKI",
      distanceToSchool: "0.6",
      travelTimeMinutes: 8,
    },
    father: {
      fullName: "Bambang Sutrisno",
      nik: "3216021811820005",
      birthPlace: "Solo",
      birthDate: "1982-11-18",
      birthYear: 1982,
      education: "SMA",
      occupation: "PEDAGANG",
      institutionName: "Toko Sembako Berkah Babelan",
      monthlyIncomeRange: "RP_2_JT_SD_5_JT",
      phone: "6281255556666",
      email: "bambang.sutrisno@contoh.id",
    },
    mother: {
      fullName: "Nurul Hidayah",
      nik: "3216024402850006",
      birthPlace: "Bekasi",
      birthDate: "1985-02-04",
      birthYear: 1985,
      education: "D3",
      occupation: "IBU_RUMAH_TANGGA",
      institutionName: "-",
      monthlyIncomeRange: "TIDAK_BERPENGHASILAN",
      phone: "6281255556667",
      email: "nurul.hidayah@contoh.id",
    },
    primaryParent: "FATHER",
  },
  {
    key: "rahmawati",
    kk: "3216021709130004",
    address: {
      street: "Jl. Perjuangan Baru Gg. Masjid No. 5",
      rt: "003",
      rw: "002",
      hamlet: "Teluk Pucung",
      village: "Teluk Pucung",
      district: "Bekasi Utara",
      regency: "Kota Bekasi",
      province: "Jawa Barat",
      postalCode: "17121",
      transportationType: "SEPEDA_MOTOR",
      distanceToSchool: "4.2",
      travelTimeMinutes: 18,
    },
    father: {
      fullName: "Ahmad Fauzan",
      nik: "3275031104810007",
      birthPlace: "Garut",
      birthDate: "1981-04-11",
      birthYear: 1981,
      education: "SMA",
      occupation: "WIRASWASTA",
      institutionName: "Bengkel Motor Amanah",
      monthlyIncomeRange: "RP_1_JT_SD_2_JT",
      phone: "6281277778889",
      email: "ahmad.fauzan@contoh.id",
    },
    mother: {
      fullName: "Siti Rahmawati",
      nik: "3275035909830008",
      birthPlace: "Bekasi",
      birthDate: "1983-09-19",
      birthYear: 1983,
      education: "S1",
      occupation: "WIRASWASTA",
      institutionName: "Katering Rumahan Ummi Siti",
      monthlyIncomeRange: "RP_2_JT_SD_5_JT",
      phone: "6281277778888",
      email: "siti.rahmawati@contoh.id",
    },
    primaryParent: "MOTHER",
  },
  {
    key: "permana",
    kk: "3216020801120005",
    address: {
      street: "Cluster Harapan Indah Residence Blok E1 No. 3",
      rt: "006",
      rw: "011",
      hamlet: "Harapan Indah",
      village: "Pusaka Rakyat",
      district: "Tarumajaya",
      regency: "Kab. Bekasi",
      province: "Jawa Barat",
      postalCode: "17214",
      transportationType: "MOBIL_PRIBADI",
      distanceToSchool: "5.5",
      travelTimeMinutes: 20,
    },
    father: {
      fullName: "Dian Permana, M.Si.",
      nik: "3216012306790009",
      birthPlace: "Yogyakarta",
      birthDate: "1979-06-23",
      birthYear: 1979,
      education: "S2",
      occupation: "PNS",
      institutionName: "Pemkab Bekasi — Dinas Pendidikan",
      monthlyIncomeRange: "RP_5_JT_SD_20_JT",
      phone: "6281299990000",
      email: "dian.permana@contoh.id",
    },
    mother: {
      fullName: "Ratna Sari Dewi, S.E.",
      nik: "3216015512810010",
      birthPlace: "Semarang",
      birthDate: "1981-12-15",
      birthYear: 1981,
      education: "S1",
      occupation: "KARYAWAN_SWASTA",
      institutionName: "PT Bank Rakyat Indonesia Tbk",
      monthlyIncomeRange: "RP_5_JT_SD_20_JT",
      phone: "6281299990001",
      email: "ratna.dewi@contoh.id",
    },
    primaryParent: "FATHER",
  },
];

const STUDENTS: StudentSeed[] = [
  {
    nis: "202601001",
    nisn: "0194829101",
    nik: "3216021506190001",
    birthCertificateNumber: "3216-LU-15072019-0001",
    name: "Muhammad Fatih Pratama",
    nickname: "Fatih",
    gender: "L",
    birthPlace: "Bekasi",
    birthDate: "2019-06-15",
    birthOrder: 2,
    siblingCount: 1,
    dailyLanguage: "Indonesia",
    className: "Kelas 1A",
    entryGrade: 1,
    enrolledOn: "2026-07-01",
    previousSchoolName: "TK Islam Al-Ikhlas Bekasi",
    previousSchoolNpsn: "69901234",
    previousSchoolAddress: "Jl. Raya Babelan No. 10, Kab. Bekasi",
    bloodType: "O",
    medicalHistory: "Tidak ada riwayat penyakit kronis",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "118.5",
    weightKg: "22.4",
    headCircumferenceCm: "51.0",
    familyKey: "pratama",
    guardianName: "Bpk. Hendra Pratama",
    scenarios: ["P", "P", "P", "P", "P"],
    characteristicAnswers: [
      "Alhamdulillah shalat 5 waktu tertib, subuh dan isya rutin berjamaah di masjid kompleks.",
      "Hafalan Juz 30 (An-Naba sampai An-Nas) lancar.",
      "Muroja'ah mandiri setiap ba'da maghrib selama 20 menit.",
      "Mandiri menyiapkan perlengkapan sekolah dan santun kepada orang tua.",
    ],
  },
  {
    nis: "202601002",
    nisn: "0194829102",
    nik: "3216022209190002",
    birthCertificateNumber: "3216-LU-22102019-0002",
    name: "Ahmad Zaki Al-Faruq",
    nickname: "Zaki",
    gender: "L",
    birthPlace: "Jakarta",
    birthDate: "2019-09-22",
    birthOrder: 2,
    siblingCount: 2,
    dailyLanguage: "Indonesia",
    className: "Kelas 1A",
    entryGrade: 1,
    enrolledOn: "2026-07-01",
    previousSchoolName: "RA Nurul Iman Kebalen",
    previousSchoolNpsn: "69752310",
    previousSchoolAddress: "Kebalen, Babelan, Kab. Bekasi",
    bloodType: "A",
    medicalHistory: "Pernah demam berdarah ringan usia 4 tahun (sembuh total)",
    foodAllergies: "Udang",
    drugAllergies: "Tidak ada",
    heightCm: "116.0",
    weightKg: "21.0",
    headCircumferenceCm: "50.5",
    familyKey: "kusuma",
    guardianName: "Ibu Rina Kusuma",
    scenarios: ["PT", "PT", "PT", "PT", "PV"],
    characteristicAnswers: [
      "Membiasakan shalat wajib tepat waktu bersama keluarga.",
      "Hafalan Juz 30 mulai An-Nas sampai Ad-Dhuha.",
      "Mengikuti bimbingan tahfidz dan membaca Iqra jilid 6 setiap sore.",
      "Ceria, aktif membantu merapikan mainan dan perlengkapan belajar.",
    ],
  },
  {
    nis: "202601003",
    nisn: "0194829103",
    nik: "3216024803190003",
    birthCertificateNumber: "3216-LU-08042019-0003",
    name: "Maryam Khadijah",
    nickname: "Maryam",
    gender: "P",
    birthPlace: "Bekasi",
    birthDate: "2019-03-08",
    birthOrder: 2,
    siblingCount: 2,
    dailyLanguage: "Indonesia & Jawa",
    className: "Kelas 1B",
    entryGrade: 1,
    enrolledOn: "2026-07-01",
    previousSchoolName: "TK Islam Baiturrahman",
    previousSchoolNpsn: "69918821",
    previousSchoolAddress: "Babelan Kota, Kab. Bekasi",
    bloodType: "B",
    medicalHistory: "Sehat, imunisasi dasar lengkap",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "115.2",
    weightKg: "20.5",
    headCircumferenceCm: "50.0",
    familyKey: "sutrisno",
    guardianName: "Bpk. Bambang Sutrisno",
    scenarios: ["P", "P", "P", "U", "U"],
    characteristicAnswers: [
      "Rutin melaksanakan shalat Magrib dan Isya berjamaah bersama kakak.",
      "Hafalan Juz 30 hingga Surah Al-Alaq.",
      "Tilawah Juz Amma bersama ibu ba'da Subuh.",
      "Sopan, rajin membantu pekerjaan ringan di rumah.",
    ],
    aid: {
      aidType: "BEASISWA_INTERNAL",
      aidNumber: "BSW-ATQ-2026-002",
      aidSource: "Yayasan At-Taqwim",
      amount: 225000,
      notes: "Keringanan SPP prestasi tahfidz & kondisi keluarga.",
    },
  },
  {
    nis: "202601004",
    nisn: "0194829104",
    nik: "3216021108190004",
    birthCertificateNumber: "3216-LU-20082019-0004",
    name: "Umar Abdul Aziz",
    nickname: "Umar",
    gender: "L",
    birthPlace: "Bekasi",
    birthDate: "2019-08-11",
    birthOrder: 3,
    siblingCount: 2,
    dailyLanguage: "Indonesia",
    className: "Kelas 1B",
    entryGrade: 1,
    enrolledOn: "2026-07-01",
    previousSchoolName: "TK Islam Baiturrahman",
    previousSchoolNpsn: "69918821",
    previousSchoolAddress: "Babelan Kota, Kab. Bekasi",
    bloodType: "O",
    medicalHistory: "Tidak ada riwayat sakit berat",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "117.4",
    weightKg: "21.8",
    headCircumferenceCm: "51.2",
    familyKey: "sutrisno",
    guardianName: "Bpk. Bambang Sutrisno",
    scenarios: ["PT", "PT", "PT", "PT", "PT"],
    characteristicAnswers: [
      "Shalat 5 waktu dilaksanakan dengan pendampingan ayah.",
      "Hafal 15 surah pendek Juz 30.",
      "Muroja'ah rutin setelah shalat Ashar.",
      "Berani tampil memimpin doa bersama di rumah.",
    ],
  },
  {
    nis: "202502015",
    nisn: "0184829105",
    nik: "3216025104180005",
    birthCertificateNumber: "3216-LU-20042018-0005",
    name: "Aisyah Ayudia Pratama",
    nickname: "Aisyah",
    gender: "P",
    birthPlace: "Bekasi",
    birthDate: "2018-04-11",
    birthOrder: 1,
    siblingCount: 1,
    dailyLanguage: "Indonesia",
    className: "Kelas 2A",
    entryGrade: 1,
    enrolledOn: "2025-07-01",
    previousSchoolName: "TK Islam Al-Ikhlas Bekasi",
    previousSchoolNpsn: "69901234",
    previousSchoolAddress: "Jl. Raya Babelan No. 10, Kab. Bekasi",
    bloodType: "A",
    medicalHistory: "Sehat, penglihatan dan pendengaran normal",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "124.0",
    weightKg: "25.0",
    headCircumferenceCm: "52.0",
    familyKey: "pratama",
    guardianName: "Bpk. Hendra Pratama",
    scenarios: ["P", "PT", "PT", "PT", "U"],
    characteristicAnswers: [
      "Shalat 5 waktu mandiri tanpa diingatkan, rutin shalat Dhuha di hari libur.",
      "Hafalan Juz 30 tuntas dan sedang memulai Juz 29 (Al-Mulk).",
      "Tilawah 1 halaman Al-Qur'an setiap hari ba'da Maghrib.",
      "Telaten membimbing adik dalam menyiapkan seragam sekolah.",
    ],
  },
  {
    nis: "202502016",
    nisn: "0184829106",
    nik: "3216021901180006",
    birthCertificateNumber: "3216-LU-28012018-0006",
    name: "Ali bin Abi Thalib",
    nickname: "Ali",
    gender: "L",
    birthPlace: "Bogor",
    birthDate: "2018-01-19",
    birthOrder: 1,
    siblingCount: 2,
    dailyLanguage: "Indonesia",
    className: "Kelas 2A",
    entryGrade: 1,
    enrolledOn: "2025-07-01",
    previousSchoolName: "RA Nurul Iman Kebalen",
    previousSchoolNpsn: "69752310",
    previousSchoolAddress: "Kebalen, Babelan, Kab. Bekasi",
    bloodType: "AB",
    medicalHistory: "Asma ringan saat cuaca dingin (jarang kambuh)",
    foodAllergies: "Es berlebih saat flu",
    drugAllergies: "Tidak ada",
    heightCm: "123.5",
    weightKg: "24.2",
    headCircumferenceCm: "51.8",
    familyKey: "kusuma",
    guardianName: "Ibu Rina Kusuma",
    scenarios: ["P", "P", "P", "PV", "U"],
    characteristicAnswers: [
      "Shalat 5 waktu terjaga, gemar ikut kajian anak setiap akhir pekan.",
      "Hafalan Juz 30 hingga Surah Al-Fajr.",
      "Rutin membaca Al-Qur'an 15 menit setiap malam.",
      "Tertib, jujur, dan bertanggung jawab menjaga barang pribadi.",
    ],
  },
  {
    nis: "202502017",
    nisn: "0184829107",
    nik: "3216025711180007",
    birthCertificateNumber: "3216-LU-01122018-0007",
    name: "Hafshah Azzahra Kusuma",
    nickname: "Hafshah",
    gender: "P",
    birthPlace: "Bekasi",
    birthDate: "2018-11-17",
    birthOrder: 3,
    siblingCount: 2,
    dailyLanguage: "Indonesia",
    className: "Kelas 2B",
    entryGrade: 1,
    enrolledOn: "2025-07-01",
    previousSchoolName: "RA Nurul Iman Kebalen",
    previousSchoolNpsn: "69752310",
    previousSchoolAddress: "Kebalen, Babelan, Kab. Bekasi",
    bloodType: "A",
    medicalHistory: "Sehat, tidak ada keluhan",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "122.0",
    weightKg: "23.5",
    headCircumferenceCm: "51.5",
    familyKey: "kusuma",
    guardianName: "Ibu Rina Kusuma",
    scenarios: ["PT", "PT", "PT", "PT", "PT"],
    characteristicAnswers: [
      "Tertib shalat Maghrib, Isya, dan Subuh berjamaah bersama ibu.",
      "Hafal Juz 30 hingga Surah Al-Insyiqaq.",
      "Muroja'ah rutin bersama kakak ba'da Ashar.",
      "Santun berbicara dan gemar berbagi dengan teman.",
    ],
  },
  {
    nis: "202502018",
    nisn: "0184829108",
    nik: "3216020307180008",
    birthCertificateNumber: "3216-LU-12072018-0008",
    name: "Zayd bin Tsabit",
    nickname: "Zayd",
    gender: "L",
    birthPlace: "Bekasi",
    birthDate: "2018-07-03",
    birthOrder: 1,
    siblingCount: 2,
    dailyLanguage: "Indonesia",
    className: "Kelas 2B",
    entryGrade: 1,
    enrolledOn: "2025-07-01",
    previousSchoolName: "TK Islam Baiturrahman",
    previousSchoolNpsn: "69918821",
    previousSchoolAddress: "Babelan Kota, Kab. Bekasi",
    bloodType: "B",
    medicalHistory: "Sehat, aktif berolahraga",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "125.1",
    weightKg: "25.8",
    headCircumferenceCm: "52.1",
    familyKey: "sutrisno",
    guardianName: "Bpk. Bambang Sutrisno",
    scenarios: ["P", "P", "PT", "PT", "U"],
    characteristicAnswers: [
      "Rutin ikut shalat berjamaah di mushola dekat rumah.",
      "Hafalan Juz 30 sampai Surah Al-Mutaffifin.",
      "Membaca Al-Qur'an setiap hari ba'da Subuh dan Maghrib.",
      "Mandiri dan cepat tanggap saat diminta bantuan orang tua.",
    ],
  },
  {
    nis: "202403010",
    nisn: "0174829109",
    nik: "3275031402170009",
    birthCertificateNumber: "3275-LU-25022017-0009",
    name: "Bilal Al-Ghifari",
    nickname: "Bilal",
    gender: "L",
    birthPlace: "Bekasi",
    birthDate: "2017-02-14",
    birthOrder: 1,
    siblingCount: 1,
    dailyLanguage: "Indonesia & Sunda",
    className: "Kelas 3A",
    entryGrade: 1,
    enrolledOn: "2024-07-01",
    previousSchoolName: "TK Islam Harapan Bangsa",
    previousSchoolNpsn: "69881045",
    previousSchoolAddress: "Teluk Pucung, Bekasi Utara",
    bloodType: "O",
    medicalHistory: "Pernah dirawat tifus tahun 2024 (sudah pulih penuh)",
    foodAllergies: "Tidak ada",
    drugAllergies: "Amoksisilin",
    heightCm: "131.0",
    weightKg: "28.4",
    headCircumferenceCm: "53.0",
    familyKey: "rahmawati",
    guardianName: "Ibu Siti Rahmawati",
    scenarios: ["P", "U", "U", "U", "U"],
    characteristicAnswers: [
      "Rajin adzan dan iqamah di mushola lingkungan saat Magrib dan Isya.",
      "Hafalan Juz 30 tuntas dan mengulang Juz 29.",
      "Muroja'ah rutin bersama adik setelah Maghrib.",
      "Sangat peduli dan ringan tangan membantu usaha ibu di rumah.",
    ],
    aid: {
      aidType: "PIP",
      aidNumber: "PIP-2026-3275-001",
      aidSource: "Kementerian Pendidikan",
      amount: 450000,
      notes: "Penerima bantuan Program Indonesia Pintar tahun berjalan.",
    },
  },
  {
    nis: "202403011",
    nisn: "0174829110",
    nik: "3275036510170010",
    birthCertificateNumber: "3275-LU-04112017-0010",
    name: "Fatimah Az-Zahra",
    nickname: "Fatimah",
    gender: "P",
    birthPlace: "Bekasi",
    birthDate: "2017-10-25",
    birthOrder: 2,
    siblingCount: 1,
    dailyLanguage: "Indonesia & Sunda",
    className: "Kelas 3A",
    entryGrade: 1,
    enrolledOn: "2024-07-01",
    previousSchoolName: "TK Islam Harapan Bangsa",
    previousSchoolNpsn: "69881045",
    previousSchoolAddress: "Teluk Pucung, Bekasi Utara",
    bloodType: "B",
    medicalHistory: "Sehat, tidak ada riwayat rawat inap",
    foodAllergies: "Kacang mete",
    drugAllergies: "Tidak ada",
    heightCm: "129.5",
    weightKg: "27.1",
    headCircumferenceCm: "52.4",
    familyKey: "rahmawati",
    guardianName: "Ibu Siti Rahmawati",
    scenarios: ["P", "P", "PT", "PT", "P"],
    characteristicAnswers: [
      "Shalat 5 waktu tepat waktu dengan kesadaran sendiri.",
      "Hafalan Juz 30 lengkap.",
      "Tilawah Al-Qur'an 2 halaman setiap hari.",
      "Disiplin mencatat tugas sekolah dan sopan kepada guru serta orang tua.",
    ],
  },
  {
    nis: "202106001",
    nisn: "0144829111",
    nik: "3216011005140011",
    birthCertificateNumber: "3216-LU-19052014-0011",
    name: "Salman Al-Farisi",
    nickname: "Salman",
    gender: "L",
    birthPlace: "Yogyakarta",
    birthDate: "2014-05-10",
    birthOrder: 1,
    siblingCount: 1,
    dailyLanguage: "Indonesia",
    className: "Kelas 6A",
    entryGrade: 1,
    enrolledOn: "2021-07-01",
    previousSchoolName: "TKIT Permata Harapan",
    previousSchoolNpsn: "69834112",
    previousSchoolAddress: "Harapan Indah, Kab. Bekasi",
    bloodType: "AB",
    medicalHistory: "Berkacamata minus ringan (-0.75)",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "147.2",
    weightKg: "39.5",
    headCircumferenceCm: "54.5",
    familyKey: "permana",
    guardianName: "Bpk. Dian Permana",
    scenarios: ["P", "P", "P", "P", "U"],
    characteristicAnswers: [
      "Menjaga shalat 5 waktu berjamaah dan shalat sunnah rawatib.",
      "Hafalan Juz 30 dan Juz 29 selesai, sedang melanjutkan Juz 28.",
      "Tilawah mandiri minimal setengah juz per hari.",
      "Mandiri, mampu menjadi teladan bagi adik dan teman kelas.",
    ],
  },
  {
    nis: "202106002",
    nisn: "0144829112",
    nik: "3216012809140012",
    birthCertificateNumber: "3216-LU-07102014-0012",
    name: "Khalid bin Walid",
    nickname: "Khalid",
    gender: "L",
    birthPlace: "Bekasi",
    birthDate: "2014-09-28",
    birthOrder: 2,
    siblingCount: 1,
    dailyLanguage: "Indonesia",
    className: "Kelas 6A",
    entryGrade: 1,
    enrolledOn: "2021-07-01",
    previousSchoolName: "TKIT Permata Harapan",
    previousSchoolNpsn: "69834112",
    previousSchoolAddress: "Harapan Indah, Kab. Bekasi",
    bloodType: "O",
    medicalHistory: "Sehat, aktif ekstrakurikuler futsal & pramuka",
    foodAllergies: "Tidak ada",
    drugAllergies: "Tidak ada",
    heightCm: "149.0",
    weightKg: "41.0",
    headCircumferenceCm: "54.8",
    familyKey: "permana",
    guardianName: "Bpk. Dian Permana",
    scenarios: ["P", "PT", "P", "PT", "PT"],
    characteristicAnswers: [
      "Rutin shalat 5 waktu dan puasa sunnah Senin-Kamis.",
      "Hafalan Juz 30 & Juz 29 mutqin.",
      "Muroja'ah rutin pagi sebelum berangkat sekolah.",
      "Memiliki jiwa kepemimpinan, jujur, dan disiplin waktu.",
    ],
  },
];

async function ensureRbac(tx: Transaction) {
  const roleIdByCode = new Map<string, string>();
  for (const [roleCode, permissions] of Object.entries(roleGrants)) {
    await tx.insert(s.roles).values({ code: roleCode }).onConflictDoNothing();
    const [role] = await tx.select().from(s.roles).where(eq(s.roles.code, roleCode));
    if (!role) throw new Error(`Role ${roleCode} tidak ditemukan`);
    roleIdByCode.set(roleCode, role.id);

    for (const permCode of permissions) {
      await tx.insert(s.permissions).values({ code: permCode }).onConflictDoNothing();
      const [perm] = await tx
        .select()
        .from(s.permissions)
        .where(eq(s.permissions.code, permCode));
      if (!perm) throw new Error(`Permission ${permCode} tidak ditemukan`);
      await tx
        .insert(s.rolePermissions)
        .values({ roleId: role.id, permissionId: perm.id })
        .onConflictDoNothing();
    }
  }
  return roleIdByCode;
}

async function ensureStaffUser(
  tx: Transaction,
  roleIdByCode: Map<string, string>,
  input: { name: string; email: string; role: "TU_KEUANGAN" | "KEPALA_SEKOLAH" },
  fallbackPasswordHash: string | null,
) {
  const email = input.email.toLowerCase();
  const [existing] = await tx.select().from(s.users).where(eq(s.users.email, email));
  if (existing) return existing;

  if (!fallbackPasswordHash) {
    throw new Error(
      `Akun staf ${email} belum ada dan SEED_STAFF_PASSWORD/INITIAL_ADMIN_PASSWORD tidak disetel`,
    );
  }
  const [created] = await tx
    .insert(s.users)
    .values({
      name: input.name,
      email,
      phone: null,
      passwordHash: fallbackPasswordHash,
      active: true,
      activatedAt: new Date(),
    })
    .returning();
  await tx
    .insert(s.userRoles)
    .values({ userId: created.id, roleId: roleIdByCode.get(input.role)! })
    .onConflictDoNothing();
  return created;
}

async function ensureGuardianUser(
  tx: Transaction,
  roleIdByCode: Map<string, string>,
  tuUserId: string,
  input: {
    name: string;
    phone: string;
    mode: "ACTIVE" | "PENDING" | "DISABLED";
  },
  fallbackWaliHash: string | null,
) {
  const phone = normalizePhone(input.phone);
  const [existing] = await tx.select().from(s.users).where(eq(s.users.phone, phone));
  if (existing) {
    if (input.mode === "PENDING" && !existing.activatedAt) {
      const [openToken] = await tx
        .select({ id: s.userTokens.id })
        .from(s.userTokens)
        .where(
          and(
            eq(s.userTokens.userId, existing.id),
            isNull(s.userTokens.usedAt),
            gt(s.userTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);
      if (!openToken) {
        await tx.insert(s.userTokens).values({
          userId: existing.id,
          purpose: "ACTIVATION",
          tokenHash: tokenHash(randomBytes(32).toString("hex")),
          expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_MS),
          createdBy: tuUserId,
        });
      }
    }
    return existing;
  }

  const passwordHash =
    input.mode === "ACTIVE" && fallbackWaliHash
      ? fallbackWaliHash
      : await hashPassword(randomBytes(32).toString("hex"));

  const [created] = await tx
    .insert(s.users)
    .values({
      name: input.name,
      email: null,
      phone,
      passwordHash,
      active: input.mode !== "DISABLED",
      activatedAt: input.mode === "PENDING" ? null : new Date(),
    })
    .returning();

  await tx
    .insert(s.userRoles)
    .values({ userId: created.id, roleId: roleIdByCode.get("WALI_MURID")! })
    .onConflictDoNothing();

  if (input.mode === "PENDING") {
    await tx.insert(s.userTokens).values({
      userId: created.id,
      purpose: "ACTIVATION",
      tokenHash: tokenHash(randomBytes(32).toString("hex")),
      expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_MS),
      createdBy: tuUserId,
    });
  }

  return created;
}

async function ensureFamilyMember(
  tx: Transaction,
  input: FamilyInput["father"],
  addressText: string,
) {
  const [existing] = await tx
    .select()
    .from(s.familyMembers)
    .where(eq(s.familyMembers.nik, input.nik))
    .limit(1);
  if (existing) {
    const [updated] = await tx
      .update(s.familyMembers)
      .set({
        fullName: input.fullName,
        birthPlace: input.birthPlace,
        birthDate: input.birthDate,
        birthYear: input.birthYear,
        lifeStatus: "ALIVE",
        education: input.education,
        occupation: input.occupation,
        institutionName: input.institutionName,
        monthlyIncomeRange: input.monthlyIncomeRange,
        phone: normalizePhone(input.phone),
        email: input.email,
        address: addressText,
        updatedAt: new Date(),
      })
      .where(eq(s.familyMembers.id, existing.id))
      .returning();
    return updated;
  }
  const [inserted] = await tx
    .insert(s.familyMembers)
    .values({
      fullName: input.fullName,
      nik: input.nik,
      birthPlace: input.birthPlace,
      birthDate: input.birthDate,
      birthYear: input.birthYear,
      lifeStatus: "ALIVE",
      education: input.education,
      occupation: input.occupation,
      institutionName: input.institutionName,
      monthlyIncomeRange: input.monthlyIncomeRange,
      phone: normalizePhone(input.phone),
      email: input.email,
      address: addressText,
    })
    .returning();
  return inserted;
}

async function main() {
  console.log("=== SDIT AT-TAQWIM: Memulai Pengisian Data Seeder Operasional Lengkap ===");
  const { db, close } = getDb();

  const staffSecret = process.env.SEED_STAFF_PASSWORD || process.env.INITIAL_ADMIN_PASSWORD;
  const staffFallbackHash = staffSecret ? await hashPassword(staffSecret) : null;
  const waliSecret = process.env.SEED_WALI_PASSWORD;
  const waliFallbackHash = waliSecret ? await hashPassword(waliSecret) : null;

  try {
    await db.transaction(async (tx) => {
      // 1. RBAC & Akun Staf (mempertahankan password akun eksisting, tidak pernah menimpa)
      const roleIdByCode = await ensureRbac(tx);
      const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || "admin@attaqwim.sch.id").toLowerCase();
      const [adminUser] = await tx.select().from(s.users).where(eq(s.users.email, adminEmail));
      if (!adminUser) {
        throw new Error(`Akun SUPER_ADMIN (${adminEmail}) belum ada. Jalankan npm run db:init terlebih dahulu.`);
      }

      const tuUser = await ensureStaffUser(
        tx,
        roleIdByCode,
        { name: "Staf Tata Usaha", email: "tu@attaqwim.sch.id", role: "TU_KEUANGAN" },
        staffFallbackHash,
      );
      const kepsekUser = await ensureStaffUser(
        tx,
        roleIdByCode,
        { name: "Kepala Sekolah", email: "kepsek@attaqwim.sch.id", role: "KEPALA_SEKOLAH" },
        staffFallbackHash,
      );
      console.log("-> 1. Akun staf terverifikasi (SUPER_ADMIN, TU_KEUANGAN, KEPALA_SEKOLAH)");

      // 2. Identitas Sekolah & Parameter Akademik
      await tx
        .insert(s.systemSettings)
        .values({
          key: "school",
          value: { schoolName: "SDIT AT-TAQWIM", phone: "6281234567890" },
        })
        .onConflictDoUpdate({
          target: s.systemSettings.key,
          set: {
            value: { schoolName: "SDIT AT-TAQWIM", phone: "6281234567890" },
            updatedAt: new Date(),
          },
        });

      const [academicYear] = await tx
        .insert(s.academicYears)
        .values({
          name: "Tahun Ajaran 2026/2027",
          startDate: "2026-07-01",
          endDate: "2027-06-30",
          active: true,
        })
        .onConflictDoUpdate({
          target: s.academicYears.name,
          set: { active: true, updatedAt: new Date() },
        })
        .returning();

      await tx
        .insert(s.sppConfigs)
        .values({ academicYearId: academicYear.id, amount: 450000, dueDay: 10 })
        .onConflictDoUpdate({
          target: s.sppConfigs.academicYearId,
          set: { amount: 450000, dueDay: 10, updatedAt: new Date() },
        });

      const classNames = ["Kelas 1A", "Kelas 1B", "Kelas 2A", "Kelas 2B", "Kelas 3A", "Kelas 6A"];
      const classMap = new Map<string, string>();
      for (const name of classNames) {
        const [cls] = await tx
          .insert(s.classes)
          .values({ name, academicYearId: academicYear.id })
          .onConflictDoUpdate({
            target: [s.classes.academicYearId, s.classes.name],
            set: { updatedAt: new Date() },
          })
          .returning();
        classMap.set(name, cls.id);
      }
      console.log(`-> 2. Identitas sekolah, TA ${academicYear.name}, SPP Rp450.000, dan ${classNames.length} rombel siap`);

      // 3. Wali Murid & 4 Status Akses Portal (login murni nomor WA, email = null)
      const hendraUser = await ensureGuardianUser(
        tx,
        roleIdByCode,
        tuUser.id,
        { name: "Bpk. Hendra Pratama", phone: "6281211112222", mode: "ACTIVE" },
        waliFallbackHash,
      );
      const rinaUser = await ensureGuardianUser(
        tx,
        roleIdByCode,
        tuUser.id,
        { name: "Ibu Rina Kusuma", phone: "6281233334444", mode: "PENDING" },
        null,
      );
      const sitiUser = await ensureGuardianUser(
        tx,
        roleIdByCode,
        tuUser.id,
        { name: "Ibu Siti Rahmawati", phone: "6281277778888", mode: "DISABLED" },
        null,
      );

      const guardianConfigs = [
        { name: "Bpk. Hendra Pratama", phone: "6281211112222", userId: hendraUser.id }, // ACCESS_ACTIVE
        { name: "Ibu Rina Kusuma", phone: "6281233334444", userId: rinaUser.id }, // ACCESS_PENDING
        { name: "Bpk. Bambang Sutrisno", phone: "6281255556666", userId: null }, // ACCESS_NONE
        { name: "Ibu Siti Rahmawati", phone: "6281277778888", userId: sitiUser.id }, // ACCESS_DISABLED
        { name: "Bpk. Dian Permana", phone: "6281299990000", userId: null }, // ACCESS_NONE
      ];

      const guardianMap = new Map<string, string>();
      for (const g of guardianConfigs) {
        const phone = normalizePhone(g.phone);
        const [existing] = await tx
          .select()
          .from(s.guardians)
          .where(eq(s.guardians.phone, phone));
        if (existing) {
          const [updated] = await tx
            .update(s.guardians)
            .set({ name: g.name, userId: g.userId, updatedAt: new Date() })
            .where(eq(s.guardians.id, existing.id))
            .returning();
          guardianMap.set(g.name, updated.id);
        } else {
          const [inserted] = await tx
            .insert(s.guardians)
            .values({ name: g.name, phone, userId: g.userId })
            .returning();
          guardianMap.set(g.name, inserted.id);
        }
      }
      console.log("-> 3. Data 5 wali murid siap (mencakup status ACCESS_ACTIVE, ACCESS_PENDING, ACCESS_NONE, ACCESS_DISABLED)");

      // 4. Master Keluarga (Orang Tua)
      const familyMap = new Map<
        string,
        {
          kk: string;
          address: FamilyInput["address"];
          fatherId: string;
          motherId: string;
          primaryParent: "FATHER" | "MOTHER";
        }
      >();
      for (const fam of FAMILIES) {
        const fullAddr = `${fam.address.street}, RT ${fam.address.rt}/RW ${fam.address.rw}, ${fam.address.village}, ${fam.address.district}, ${fam.address.regency}`;
        const father = await ensureFamilyMember(tx, fam.father, fullAddr);
        const mother = await ensureFamilyMember(tx, fam.mother, fullAddr);
        familyMap.set(fam.key, {
          kk: fam.kk,
          address: fam.address,
          fatherId: father.id,
          motherId: mother.id,
          primaryParent: fam.primaryParent,
        });
      }

      // 5. Templat Karakteristik Siswa (dibutuhkan untuk kelengkapan master siswa bagian 9)
      let [formTemplate] = await tx
        .select()
        .from(s.characteristicFormTemplates)
        .where(
          eq(
            s.characteristicFormTemplates.name,
            "Instrumen Karakter & Ibadah Harian Ganjil 2026/2027",
          ),
        );
      if (!formTemplate) {
        [formTemplate] = await tx
          .insert(s.characteristicFormTemplates)
          .values({
            name: "Instrumen Karakter & Ibadah Harian Ganjil 2026/2027",
            deadline: "2026-12-20",
            active: true,
          })
          .returning();
      }
      const existingFields = await tx
        .select()
        .from(s.characteristicFormFields)
        .where(eq(s.characteristicFormFields.templateId, formTemplate.id))
        .orderBy(s.characteristicFormFields.position);
      const fieldIds: string[] = [];
      if (existingFields.length === 0) {
        const fieldDefs = [
          { label: "Kedisiplinan Shalat Fardhu 5 Waktu di Rumah / Masjid", position: 1 },
          { label: "Capaian Hafalan Al-Qur'an (Juz / Surah Terakhir)", position: 2 },
          { label: "Rutinitas Muroja'ah dan Tilawah Mandiri", position: 3 },
          { label: "Kemandirian, Akhlak, dan Adab Terhadap Orang Tua", position: 4 },
        ];
        for (const f of fieldDefs) {
          const [field] = await tx
            .insert(s.characteristicFormFields)
            .values({
              templateId: formTemplate.id,
              label: f.label,
              position: f.position,
              required: true,
            })
            .returning();
          fieldIds.push(field.id);
        }
      } else {
        for (const f of existingFields) fieldIds.push(f.id);
      }

      // 6. Data Lengkap Master Siswa V3 (seluruh 12 siswa pada 6 kelas)
      const studentMap = new Map<string, string>();
      let seq = 1;
      for (const st of STUDENTS) {
        const fam = familyMap.get(st.familyKey)!;
        const classId = classMap.get(st.className)!;
        const guardianId = guardianMap.get(st.guardianName)!;

        const [student] = await tx
          .insert(s.students)
          .values({
            nis: st.nis,
            nisn: st.nisn,
            nik: st.nik,
            familyCardNumber: fam.kk,
            birthCertificateNumber: st.birthCertificateNumber,
            name: st.name,
            nickname: st.nickname,
            gender: st.gender,
            birthPlace: st.birthPlace,
            birthDate: st.birthDate,
            photoUrl: null,
            religion: "Islam",
            citizenship: "WNI",
            birthOrder: st.birthOrder,
            siblingCount: st.siblingCount,
            dailyLanguage: st.dailyLanguage,
            studentStatus: "ACTIVE",
            classId,
            enrolledOn: st.enrolledOn,
            active: true,
          })
          .onConflictDoUpdate({
            target: s.students.nis,
            set: {
              nisn: st.nisn,
              nik: st.nik,
              familyCardNumber: fam.kk,
              birthCertificateNumber: st.birthCertificateNumber,
              name: st.name,
              nickname: st.nickname,
              gender: st.gender,
              birthPlace: st.birthPlace,
              birthDate: st.birthDate,
              religion: "Islam",
              citizenship: "WNI",
              birthOrder: st.birthOrder,
              siblingCount: st.siblingCount,
              dailyLanguage: st.dailyLanguage,
              studentStatus: "ACTIVE",
              classId,
              enrolledOn: st.enrolledOn,
              active: true,
              updatedAt: new Date(),
            },
          })
          .returning();
        studentMap.set(st.name, student.id);

        await tx
          .insert(s.guardianStudents)
          .values({ guardianId, studentId: student.id })
          .onConflictDoNothing();

        // Alamat KK (IDENTITY) & Domisili (DOMICILE)
        for (const addressType of ["IDENTITY", "DOMICILE"] as const) {
          await tx
            .insert(s.studentAddresses)
            .values({
              studentId: student.id,
              addressType,
              address: fam.address.street,
              rt: fam.address.rt,
              rw: fam.address.rw,
              hamlet: fam.address.hamlet,
              province: fam.address.province,
              regency: fam.address.regency,
              district: fam.address.district,
              village: fam.address.village,
              postalCode: fam.address.postalCode,
              residenceType: "BERSAMA_ORANG_TUA",
              transportationType: fam.address.transportationType,
              distanceToSchool: fam.address.distanceToSchool,
              travelTimeMinutes: fam.address.travelTimeMinutes,
            })
            .onConflictDoUpdate({
              target: [s.studentAddresses.studentId, s.studentAddresses.addressType],
              set: {
                address: fam.address.street,
                rt: fam.address.rt,
                rw: fam.address.rw,
                hamlet: fam.address.hamlet,
                province: fam.address.province,
                regency: fam.address.regency,
                district: fam.address.district,
                village: fam.address.village,
                postalCode: fam.address.postalCode,
                residenceType: "BERSAMA_ORANG_TUA",
                transportationType: fam.address.transportationType,
                distanceToSchool: fam.address.distanceToSchool,
                travelTimeMinutes: fam.address.travelTimeMinutes,
                updatedAt: new Date(),
              },
            });
        }

        // Relasi Ayah & Ibu (beserta penanda Kontak Utama, Penanggung Jawab SPP, & Kontak Darurat)
        const fatherPrimary = fam.primaryParent === "FATHER";
        const motherPrimary = fam.primaryParent === "MOTHER";
        for (const rel of [
          { memberId: fam.fatherId, type: "FATHER", primary: fatherPrimary },
          { memberId: fam.motherId, type: "MOTHER", primary: motherPrimary },
        ]) {
          await tx
            .insert(s.studentFamilyMembers)
            .values({
              studentId: student.id,
              familyMemberId: rel.memberId,
              relationshipType: rel.type,
              isPrimaryContact: rel.primary,
              isPaymentResponsible: rel.primary,
              isEmergencyContact: rel.primary,
            })
            .onConflictDoUpdate({
              target: [
                s.studentFamilyMembers.studentId,
                s.studentFamilyMembers.familyMemberId,
                s.studentFamilyMembers.relationshipType,
              ],
              set: {
                isPrimaryContact: rel.primary,
                isPaymentResponsible: rel.primary,
                isEmergencyContact: rel.primary,
                updatedAt: new Date(),
              },
            });
        }

        // Registrasi / Enrollment
        const existingEnrollment = await tx
          .select({ id: s.studentEnrollments.id })
          .from(s.studentEnrollments)
          .where(eq(s.studentEnrollments.studentId, student.id))
          .limit(1);
        if (existingEnrollment.length === 0) {
          await tx.insert(s.studentEnrollments).values({
            studentId: student.id,
            registrationNumber: `REG-2026-${String(seq).padStart(3, "0")}`,
            registrationType: "NEW_STUDENT",
            registrationDate: st.enrolledOn,
            acceptedDate: st.enrolledOn,
            enrollmentDate: st.enrolledOn,
            academicYearId: academicYear.id,
            classId,
            entryGrade: st.entryGrade,
            attendedPaud: true,
            attendedKindergarten: true,
            previousSchoolName: st.previousSchoolName,
            previousSchoolNpsn: st.previousSchoolNpsn,
            previousSchoolAddress: st.previousSchoolAddress,
            enrollmentStatus: "ACTIVE",
            effectiveStartDate: st.enrolledOn,
            notes: `Siswa aktif ${st.className} Tahun Ajaran 2026/2027`,
          });
        }

        // Profil Kesehatan
        await tx
          .insert(s.studentHealthProfiles)
          .values({
            studentId: student.id,
            bloodType: st.bloodType,
            medicalHistory: st.medicalHistory,
            foodAllergies: st.foodAllergies,
            drugAllergies: st.drugAllergies,
            hasSpecialNeeds: false,
            specialNeedsTypes: [],
            routineMedication: "Tidak ada",
            emergencyHandlingNotes: "Hubungi kontak darurat wali murid segera bila diperlukan.",
            assistanceNeeds: "Tidak ada",
            notes: "Data kesehatan awal tahun ajaran telah dikonfirmasi orang tua.",
          })
          .onConflictDoUpdate({
            target: s.studentHealthProfiles.studentId,
            set: {
              bloodType: st.bloodType,
              medicalHistory: st.medicalHistory,
              foodAllergies: st.foodAllergies,
              drugAllergies: st.drugAllergies,
              updatedAt: new Date(),
            },
          });

        // Pengukuran Fisik Periodik Semester 1
        const existingPeriodic = await tx
          .select({ id: s.studentPeriodicData.id })
          .from(s.studentPeriodicData)
          .where(eq(s.studentPeriodicData.studentId, student.id))
          .limit(1);
        if (existingPeriodic.length === 0) {
          await tx.insert(s.studentPeriodicData).values({
            studentId: student.id,
            academicYearId: academicYear.id,
            semester: 1,
            measurementDate: "2026-08-15",
            heightCm: st.heightCm,
            weightKg: st.weightKg,
            headCircumferenceCm: st.headCircumferenceCm,
            notes: "Pengukuran UKS rutin awal Semester Ganjil 2026/2027",
            recordedBy: tuUser.id,
          });
        }

        // Bantuan Pendidikan (bila ada)
        if (st.aid) {
          const existingAid = await tx
            .select({ id: s.studentAidRecords.id })
            .from(s.studentAidRecords)
            .where(eq(s.studentAidRecords.studentId, student.id))
            .limit(1);
          if (existingAid.length === 0) {
            await tx.insert(s.studentAidRecords).values({
              studentId: student.id,
              aidType: st.aid.aidType,
              aidNumber: st.aid.aidNumber,
              aidSource: st.aid.aidSource,
              startDate: "2026-07-01",
              endDate: "2027-06-30",
              amount: st.aid.amount,
              status: "ACTIVE",
              notes: st.aid.notes,
            });
          }
        }

        // Pengisian Karakteristik Siswa (agar seluruh 12 siswa lengkap bagian karakteristik)
        const [existingSub] = await tx
          .select({ id: s.characteristicSubmissions.id })
          .from(s.characteristicSubmissions)
          .where(
            and(
              eq(s.characteristicSubmissions.templateId, formTemplate.id),
              eq(s.characteristicSubmissions.studentId, student.id),
            ),
          );
        if (!existingSub) {
          const [submission] = await tx
            .insert(s.characteristicSubmissions)
            .values({
              templateId: formTemplate.id,
              studentId: student.id,
              submittedBy: st.guardianName === "Bpk. Hendra Pratama" ? hendraUser.id : tuUser.id,
            })
            .returning();
          for (let fIdx = 0; fIdx < fieldIds.length; fIdx++) {
            await tx.insert(s.characteristicAnswers).values({
              submissionId: submission.id,
              fieldId: fieldIds[fIdx],
              value: st.characteristicAnswers[fIdx],
            });
          }
        }

        seq++;
      }

      // Contoh 1 Draf Pendaftaran Siswa Baru (untuk menu Draf di /master/siswa)
      const existingDrafts = await tx
        .select({ id: s.studentDrafts.id })
        .from(s.studentDrafts)
        .where(eq(s.studentDrafts.userId, tuUser.id))
        .limit(1);
      if (existingDrafts.length === 0) {
        await tx.insert(s.studentDrafts).values({
          userId: tuUser.id,
          status: "DRAFT",
          revision: 1,
          data: {
            studentName: "Zainab Al-Kubra (Calon Pindahan)",
            stepName: "Alamat & Domisili",
            student: {
              name: "Zainab Al-Kubra",
              nickname: "Zainab",
              nis: "202602099",
              gender: "P",
              birthPlace: "Bekasi",
              birthDate: "2018-06-14",
              religion: "Islam",
              citizenship: "WNI",
            },
            registration: {
              registrationType: "TRANSFER_STUDENT",
              classId: classMap.get("Kelas 2B"),
              enrolledOn: "2026-11-30",
            },
          },
        });
      }

      // Contoh 1 Pengajuan Perubahan Biodata dari Wali Aktif (antrean review TU di /master/siswa)
      const fatihId = studentMap.get("Muhammad Fatih Pratama")!;
      const existingChangeReq = await tx
        .select({ id: s.studentProfileChangeRequests.id })
        .from(s.studentProfileChangeRequests)
        .where(eq(s.studentProfileChangeRequests.studentId, fatihId))
        .limit(1);
      if (existingChangeReq.length === 0) {
        await tx.insert(s.studentProfileChangeRequests).values({
          studentId: fatihId,
          requestedBy: hendraUser.id,
          status: "SUBMITTED",
          revision: 1,
          patch: {
            street: "Jl. Raya Babelan Indah Blok C4 No. 12A",
            rt: "004",
            rw: "009",
            village: "Bahagia",
            district: "Babelan",
            postalCode: "17610",
            reason: "Penyesuaian nomor rumah (12A) sesuai pembaruan Kartu Keluarga terbaru.",
          },
        });
      }
      console.log(`-> 4. Master Siswa V3 lengkap terisi untuk ${STUDENTS.length} siswa (+ 1 draf & 1 pengajuan perubahan wali)`);

      // 7. Tagihan SPP (Juli s/d November 2026) & Pembayaran Idempoten
      const months = [
        { month: "2026-07-01", dueDate: "2026-07-10" },
        { month: "2026-08-01", dueDate: "2026-08-10" },
        { month: "2026-09-01", dueDate: "2026-09-10" },
        { month: "2026-10-01", dueDate: "2026-10-10" },
        { month: "2026-11-01", dueDate: "2026-11-10" },
      ];
      let invoiceCount = 0;
      let paymentCount = 0;

      for (const st of STUDENTS) {
        const studentId = studentMap.get(st.name)!;
        for (let i = 0; i < months.length; i++) {
          const { month, dueDate } = months[i];
          const scenario = st.scenarios[i];
          const invStatus: "PAID" | "PENDING_VERIFICATION" | "OVERDUE" =
            scenario === "P" || scenario === "PT"
              ? "PAID"
              : scenario === "PV"
                ? "PENDING_VERIFICATION"
                : "OVERDUE";

          const [invoice] = await tx
            .insert(s.invoices)
            .values({
              studentId,
              academicYearId: academicYear.id,
              month,
              dueDate,
              amount: 450000,
              status: invStatus,
            })
            .onConflictDoUpdate({
              target: [s.invoices.studentId, s.invoices.academicYearId, s.invoices.month],
              set: { status: invStatus, amount: 450000, updatedAt: new Date() },
            })
            .returning();
          invoiceCount++;

          if (scenario === "P" || scenario === "PT" || scenario === "PV") {
            const existingItem = await tx
              .select({ paymentId: s.paymentInvoiceItems.paymentId })
              .from(s.paymentInvoiceItems)
              .where(eq(s.paymentInvoiceItems.invoiceId, invoice.id))
              .limit(1);
            if (existingItem.length === 0) {
              const isCash = scenario === "P";
              const isPending = scenario === "PV";
              const [payment] = await tx
                .insert(s.payments)
                .values({
                  studentId,
                  createdBy: isCash
                    ? tuUser.id
                    : st.guardianName === "Bpk. Hendra Pratama"
                      ? hendraUser.id
                      : tuUser.id,
                  idempotencyKey: randomUUID(),
                  amount: 450000,
                  method: isCash ? "CASH" : "TRANSFER",
                  status: isPending ? "PENDING_VERIFICATION" : "APPROVED",
                  paidOn: dueDate,
                  notes: isCash
                    ? `Pembayaran Tunai Kasir SPP Bulan ${month.slice(0, 7)}`
                    : `Transfer Bank Pembayaran SPP Bulan ${month.slice(0, 7)}`,
                  reviewedBy: isPending ? null : tuUser.id,
                  reviewReason: isPending ? null : "Verifikasi bukti pembayaran valid",
                })
                .returning();

              await tx.insert(s.paymentInvoiceItems).values({
                paymentId: payment.id,
                invoiceId: invoice.id,
                amount: 450000,
              });
              paymentCount++;
            }
          }
        }
      }
      console.log(`-> 5. Keuangan SPP: ${invoiceCount} tagihan & ${paymentCount} transaksi baru dicatat`);

      // 8. Jenis & Periode Ujian, Kelayakan, Dispensasi, dan Kartu Ber-QR
      const [ptsType] = await tx
        .insert(s.examTypes)
        .values({ name: "Penilaian Tengah Semester (PTS)" })
        .onConflictDoUpdate({ target: s.examTypes.name, set: { updatedAt: new Date() } })
        .returning();
      const [pasType] = await tx
        .insert(s.examTypes)
        .values({ name: "Penilaian Akhir Semester (PAS)" })
        .onConflictDoUpdate({ target: s.examTypes.name, set: { updatedAt: new Date() } })
        .returning();

      let [ptsPeriod] = await tx
        .select()
        .from(s.examPeriods)
        .where(eq(s.examPeriods.name, "PTS Ganjil 2026/2027"));
      if (!ptsPeriod) {
        [ptsPeriod] = await tx
          .insert(s.examPeriods)
          .values({
            name: "PTS Ganjil 2026/2027",
            academicYearId: academicYear.id,
            examTypeId: ptsType.id,
            semester: 1,
            startDate: "2026-09-21",
            endDate: "2026-09-26",
            administrativeDeadline: "2026-09-15",
            requiredUntilMonth: "2026-09-01",
            guardianDownload: true,
          })
          .returning();
      }

      let [pasPeriod] = await tx
        .select()
        .from(s.examPeriods)
        .where(eq(s.examPeriods.name, "PAS Ganjil 2026/2027"));
      if (!pasPeriod) {
        [pasPeriod] = await tx
          .insert(s.examPeriods)
          .values({
            name: "PAS Ganjil 2026/2027",
            academicYearId: academicYear.id,
            examTypeId: pasType.id,
            semester: 1,
            startDate: "2026-12-07",
            endDate: "2026-12-12",
            administrativeDeadline: "2026-12-01",
            requiredUntilMonth: "2026-11-01",
            guardianDownload: false,
          })
          .returning();
      }

      let cardCount = 0;
      for (const st of STUDENTS) {
        const studentId = studentMap.get(st.name)!;
        const isBilal = st.name === "Bilal Al-Ghifari";

        // Evaluasi PTS Ganjil (syarat lunas s/d Sept 2026)
        if (isBilal) {
          const [dispensation] = await tx
            .insert(s.dispensations)
            .values({
              studentId,
              examPeriodId: ptsPeriod.id,
              requestedBy: tuUser.id,
              reason: "Keluarga tertimpa musibah sakit, memohon izin mengikuti ujian dengan komitmen pelunasan.",
              status: "APPROVED",
            })
            .onConflictDoUpdate({
              target: [s.dispensations.studentId, s.dispensations.examPeriodId],
              set: { status: "APPROVED", updatedAt: new Date() },
            })
            .returning();

          const existingReview = await tx
            .select({ id: s.dispensationReviews.id })
            .from(s.dispensationReviews)
            .where(eq(s.dispensationReviews.dispensationId, dispensation.id))
            .limit(1);
          if (existingReview.length === 0) {
            await tx.insert(s.dispensationReviews).values({
              dispensationId: dispensation.id,
              reviewerId: kepsekUser.id,
              action: "APPROVED",
              notes: "Disetujui oleh Kepala Sekolah dengan mempertimbangkan kondisi keluarga siswa.",
            });
          }

          await tx
            .insert(s.paymentPromises)
            .values({ dispensationId: dispensation.id, amount: 900000, promisedOn: "2026-10-15" })
            .onConflictDoUpdate({
              target: s.paymentPromises.dispensationId,
              set: { amount: 900000, promisedOn: "2026-10-15", updatedAt: new Date() },
            });

          await tx
            .insert(s.studentExamEligibilities)
            .values({
              studentId,
              examPeriodId: ptsPeriod.id,
              status: "ELIGIBLE_DISPENSATION",
              reason: "Dispensasi disetujui Kepala Sekolah (Komitmen janji bayar: 15 Okt 2026)",
            })
            .onConflictDoUpdate({
              target: [s.studentExamEligibilities.studentId, s.studentExamEligibilities.examPeriodId],
              set: {
                status: "ELIGIBLE_DISPENSATION",
                reason: "Dispensasi disetujui Kepala Sekolah (Komitmen janji bayar: 15 Okt 2026)",
                updatedAt: new Date(),
              },
            });
        } else {
          await tx
            .insert(s.studentExamEligibilities)
            .values({
              studentId,
              examPeriodId: ptsPeriod.id,
              status: "ELIGIBLE",
              reason: "Lunas seluruh kewajiban administrasi SPP s/d September 2026",
            })
            .onConflictDoUpdate({
              target: [s.studentExamEligibilities.studentId, s.studentExamEligibilities.examPeriodId],
              set: {
                status: "ELIGIBLE",
                reason: "Lunas seluruh kewajiban administrasi SPP s/d September 2026",
                updatedAt: new Date(),
              },
            });
        }

        await tx
          .insert(s.examCards)
          .values({
            studentId,
            examPeriodId: ptsPeriod.id,
            createdBy: adminUser.id,
            verificationCode: randomUUID(),
          })
          .onConflictDoNothing();
        cardCount++;

        // Evaluasi PAS Ganjil (syarat lunas s/d Nov 2026)
        const paidAllNov = st.scenarios.every((sc) => sc === "P" || sc === "PT");
        const unpaidCount = st.scenarios.filter((sc) => sc !== "P" && sc !== "PT").length;
        await tx
          .insert(s.studentExamEligibilities)
          .values({
            studentId,
            examPeriodId: pasPeriod.id,
            status: paidAllNov ? "ELIGIBLE" : "NOT_ELIGIBLE",
            reason: paidAllNov
              ? "Seluruh invoice wajib lunas"
              : `0 invoice wajib belum terbit; ${unpaidCount} invoice belum lunas`,
          })
          .onConflictDoUpdate({
            target: [s.studentExamEligibilities.studentId, s.studentExamEligibilities.examPeriodId],
            set: {
              status: paidAllNov ? "ELIGIBLE" : "NOT_ELIGIBLE",
              reason: paidAllNov
                ? "Seluruh invoice wajib lunas"
                : `0 invoice wajib belum terbit; ${unpaidCount} invoice belum lunas`,
              updatedAt: new Date(),
            },
          });
      }

      // Antrean dispensasi aktif untuk PAS Ganjil
      const maryamId = studentMap.get("Maryam Khadijah")!;
      await tx
        .insert(s.dispensations)
        .values({
          studentId: maryamId,
          examPeriodId: pasPeriod.id,
          requestedBy: tuUser.id,
          reason: "Usaha orang tua sedang mengalami penurunan omset, mengajukan penundaan SPP Oktober-November.",
          status: "SUBMITTED",
        })
        .onConflictDoNothing();

      const aliId = studentMap.get("Ali bin Abi Thalib")!;
      const [aliDisp] = await tx
        .insert(s.dispensations)
        .values({
          studentId: aliId,
          examPeriodId: pasPeriod.id,
          requestedBy: tuUser.id,
          reason: "Menunggu pembayaran gaji orang tua tanggal 25, memohon dispensasi PAS.",
          status: "REVIEWED",
        })
        .onConflictDoUpdate({
          target: [s.dispensations.studentId, s.dispensations.examPeriodId],
          set: { status: "REVIEWED", updatedAt: new Date() },
        })
        .returning();

      const existingAliReview = await tx
        .select({ id: s.dispensationReviews.id })
        .from(s.dispensationReviews)
        .where(eq(s.dispensationReviews.dispensationId, aliDisp.id))
        .limit(1);
      if (existingAliReview.length === 0) {
        await tx.insert(s.dispensationReviews).values({
          dispensationId: aliDisp.id,
          reviewerId: tuUser.id,
          action: "REVIEWED",
          notes: "Berkas surat permohonan telah diverifikasi staf TU. Diteruskan ke Kepala Sekolah.",
        });
      }
      console.log(`-> 6. Ujian & Kelayakan: ${cardCount} kartu PTS terbit, evaluasi PAS & 2 antrean dispensasi aktif`);

      // 9. Audit Log Seeder
      await tx.insert(s.auditLogs).values({
        userId: adminUser.id,
        action: "DATA_SEED_COMPLETED",
        entity: "system",
        entityId: "seed-2026-v2",
        after: {
          students: STUDENTS.length,
          classes: classNames.length,
          invoices: invoiceCount,
          examCards: cardCount,
        },
      });
    });

    console.log("\n=== SEEDER LENGKAP BERHASIL DIJALANKAN ===");
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error("Gagal menjalankan seeder:", err instanceof Error ? err.message : err);
  process.exit(1);
});

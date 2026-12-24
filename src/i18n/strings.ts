/* French and Arabic strings. Arabic uses Tunisian usage (month names, "Aslema"). */

export type Lang = "fr" | "ar";

const S = {
  app_name: { fr: "Waqti", ar: "وقتي" },
  tagline: { fr: "Votre temps de travail, dans votre poche.", ar: "وقت عملك في جيبك." },

  // Welcome / sign-in
  welcome_title: { fr: "Aslema !", ar: "عسلامة!" },
  welcome_clock: { fr: "Pointez en glissant le doigt", ar: "سجّل حضورك بحركة إصبع" },
  welcome_plan: { fr: "Voyez votre planning", ar: "اطّلع على تخطيطك" },
  welcome_leave: { fr: "Demandez vos congés", ar: "اطلب إجازاتك" },
  try_demo: { fr: "Essayer la démo", ar: "جرّب النسخة التجريبية" },
  try_demo_sub: { fr: "Données d'exemple, rien ne quitte le téléphone.", ar: "بيانات تجريبية، لا شيء يغادر الهاتف." },
  connect_company: { fr: "Se connecter", ar: "تسجيل الدخول" },
  other_server: { fr: "Autre serveur", ar: "خادم آخر" },
  server_title: { fr: "Serveur de votre entreprise", ar: "خادم شركتك" },
  server_help: { fr: "Votre service RH vous donne cette adresse. Elle commence par https://", ar: "تعطيك إدارة الموارد البشرية هذا العنوان. يبدأ بـ https://" },
  server_label: { fr: "Adresse du serveur", ar: "عنوان الخادم" },
  server_check: { fr: "Vérifier", ar: "تحقّق" },
  server_https_only: { fr: "L'adresse doit commencer par https://", ar: "يجب أن يبدأ العنوان بـ https://" },
  server_unreachable: { fr: "Serveur injoignable. Vérifiez l'adresse et votre connexion.", ar: "تعذّر الوصول إلى الخادم. تحقّق من العنوان ومن اتصالك." },
  server_found: { fr: "Serveur Waqti trouvé", ar: "تم العثور على خادم وقتي" },
  signin_title: { fr: "Connexion", ar: "تسجيل الدخول" },
  email: { fr: "E-mail professionnel", ar: "البريد الإلكتروني المهني" },
  password: { fr: "Mot de passe", ar: "كلمة السر" },
  signin: { fr: "Se connecter", ar: "دخول" },
  signin_failed: { fr: "E-mail ou mot de passe incorrect.", ar: "البريد أو كلمة السر غير صحيحة." },
  dev_signin_note: { fr: "Serveur de test : connexion par e-mail seul.", ar: "خادم تجريبي: الدخول بالبريد فقط." },
  no_employee: { fr: "Ce compte n'est relié à aucune fiche salarié. Contactez votre service RH.", ar: "هذا الحساب غير مرتبط بملف موظف. اتصل بالموارد البشرية." },
  back: { fr: "Retour", ar: "رجوع" },

  // Tabs
  tab_clock: { fr: "Pointer", ar: "تسجيل" },
  tab_plan: { fr: "Planning", ar: "التخطيط" },
  tab_hours: { fr: "Heures", ar: "ساعاتي" },
  tab_leave: { fr: "Congés", ar: "إجازاتي" },

  // Clock
  hello: { fr: "Aslema", ar: "عسلامة" },
  today_shift: { fr: "Horaire du jour", ar: "توقيت اليوم" },
  no_shift: { fr: "Pas de poste prévu aujourd'hui", ar: "لا توجد مناوبة مبرمجة اليوم" },
  rest_day: { fr: "Repos", ar: "راحة" },
  clock_in: { fr: "Pointer l'entrée", ar: "سجّل الدخول" },
  clock_out: { fr: "Sortie", ar: "خروج" },
  break_start: { fr: "Pause", ar: "استراحة" },
  break_end: { fr: "Reprendre", ar: "استئناف" },
  slide_in: { fr: "Glisser pour pointer l'entrée", ar: "اسحب لتسجيل الدخول" },
  slide_out: { fr: "Glisser pour pointer la sortie", ar: "اسحب لتسجيل الخروج" },
  slide_resume: { fr: "Glisser pour reprendre", ar: "اسحب لاستئناف العمل" },
  day_done: { fr: "Votre journée est terminée", ar: "انتهى يوم عملك" },
  now_label: { fr: "Heure actuelle", ar: "الساعة الآن" },
  state_out: { fr: "Vous n'avez pas pointé", ar: "لم تسجّل بعد" },
  state_in: { fr: "Au travail depuis", ar: "في العمل منذ" },
  state_break: { fr: "En pause depuis", ar: "في استراحة منذ" },
  worked_today: { fr: "Travaillé aujourd'hui", ar: "عملت اليوم" },
  confirm_in: { fr: "Entrée à", ar: "دخول على الساعة" },
  confirm_out: { fr: "Sortie à", ar: "خروج على الساعة" },
  confirm_break_start: { fr: "Début de pause à", ar: "بداية الاستراحة على الساعة" },
  confirm_break_end: { fr: "Reprise à", ar: "الاستئناف على الساعة" },
  cancel: { fr: "Annuler", ar: "إلغاء" },
  confirm: { fr: "Confirmer", ar: "تأكيد" },
  saved_in: { fr: "Entrée enregistrée", ar: "تم تسجيل الدخول" },
  saved_out: { fr: "Sortie enregistrée", ar: "تم تسجيل الخروج" },
  saved_break_start: { fr: "Pause commencée", ar: "بدأت الاستراحة" },
  saved_break_end: { fr: "Pause terminée", ar: "انتهت الاستراحة" },
  saved_offline: { fr: "Enregistré sur le téléphone, sera envoyé dès que possible.", ar: "حُفظ على الهاتف وسيُرسل في أقرب وقت." },
  geo_locating: { fr: "Localisation…", ar: "تحديد الموقع…" },
  geo_ok: { fr: "Position prise", ar: "تم تحديد الموقع" },
  geo_denied: { fr: "Localisation refusée. Votre site peut l'exiger pour pointer.", ar: "تم رفض تحديد الموقع. قد يطلبه موقع عملك للتسجيل." },
  geo_unavailable: { fr: "Position indisponible (GPS)", ar: "الموقع غير متوفر (GPS)" },
  geo_settings: { fr: "Ouvrir les réglages", ar: "فتح الإعدادات" },
  geo_note: { fr: "La position n'est prise qu'au moment du pointage, jamais en arrière-plan.", ar: "يُؤخذ الموقع لحظة التسجيل فقط، وليس في الخلفية أبدًا." },
  err_outside_geofence: { fr: "Vous êtes hors de la zone du site", ar: "أنت خارج منطقة موقع العمل" },
  err_position_required: { fr: "Votre site exige la position pour pointer. Autorisez la localisation.", ar: "موقع عملك يتطلب تحديد الموقع للتسجيل. اسمح بالوصول إلى الموقع." },
  err_self_service_disabled: { fr: "Votre entreprise pointe uniquement sur les pointeuses.", ar: "شركتك تسجّل الحضور عبر آلات البصمة فقط." },
  err_not_clocked_in: { fr: "Pointez l'entrée avant de commencer une pause.", ar: "سجّل الدخول قبل بدء الاستراحة." },
  err_not_on_break: { fr: "Aucune pause en cours.", ar: "لا توجد استراحة جارية." },
  err_already_clocked_in: { fr: "Vous avez déjà pointé votre entrée.", ar: "سبق أن سجّلت دخولك." },
  err_already_on_break: { fr: "Une pause est déjà en cours.", ar: "توجد استراحة جارية بالفعل." },
  err_forbidden: { fr: "Ce compte n'a pas le droit de pointer. Contactez votre service RH.", ar: "هذا الحساب غير مخوّل للتسجيل. اتصل بالموارد البشرية." },
  err_generic: { fr: "Une erreur est survenue. Réessayez.", ar: "حدث خطأ. أعد المحاولة." },
  err_session: { fr: "Votre session a expiré. Reconnectez-vous.", ar: "انتهت جلستك. أعد تسجيل الدخول." },
  devices_only: { fr: "Votre entreprise pointe sur les pointeuses à empreinte. Vos pointages apparaissent ici.", ar: "تسجّل شركتك الحضور بآلات البصمة. تظهر تسجيلاتك هنا." },
  today_punches: { fr: "Pointages du jour", ar: "تسجيلات اليوم" },
  no_punch: { fr: "Aucun pointage pour l'instant.", ar: "لا توجد تسجيلات بعد." },
  pending: { fr: "Enregistré sur le téléphone", ar: "محفوظ على الهاتف" },
  held: { fr: "À valider par votre responsable", ar: "في انتظار موافقة مسؤولك" },
  blocked: { fr: "Bloqué", ar: "متوقّف" },
  held_text: { fr: "Le serveur a bien reçu ce pointage, mais son heure n'a pas pu être vérifiée. Il ne compte pas encore : votre responsable doit le valider.", ar: "استلم الخادم هذا التسجيل، لكن تعذّر التحقق من توقيته. لن يُحتسب قبل أن يوافق عليه مسؤولك." },
  saved_held: { fr: "Reçu par le serveur, à valider par votre responsable.", ar: "استلمه الخادم، في انتظار موافقة مسؤولك." },
  blocked_title: { fr: "bloqué, contactez le support", ar: "متوقّف، اتصل بالدعم" },
  blocked_text: { fr: "Ce pointage reste sur le téléphone : le serveur ne l'accepte pas pour l'instant. Il sera réessayé automatiquement et n'est pas perdu.", ar: "هذا التسجيل باقٍ على الهاتف: الخادم لا يقبله حاليًا. ستُعاد المحاولة تلقائيًا ولن يضيع." },
  blocked_invalid_text: { fr: "Ce pointage est abîmé sur le téléphone et ne peut pas être envoyé tel quel. Il est gardé : montrez cet écran au support.", ar: "هذا التسجيل تالف على الهاتف ولا يمكن إرساله كما هو. تم الاحتفاظ به: اعرض هذه الشاشة على الدعم." },
  flag_clock_corrected: { fr: "Heure corrigée par le serveur", ar: "صحّح الخادم التوقيت" },
  flag_offline: { fr: "Fait hors connexion", ar: "سُجّل بدون اتصال" },
  flag_sequence_conflict: { fr: "Ordre à vérifier par votre responsable", ar: "الترتيب يحتاج مراجعة مسؤولك" },
  flag_outside_geofence: { fr: "Hors de la zone du site", ar: "خارج منطقة الموقع" },
  flag_position_missing: { fr: "Sans position", ar: "بدون موقع" },
  flag_position_imprecise: { fr: "Position imprécise", ar: "موقع غير دقيق" },
  flag_position_mocked: { fr: "Position simulée", ar: "موقع وهمي" },
  flag_self_service_disabled: { fr: "Pointage par téléphone non autorisé", ar: "التسجيل بالهاتف غير مسموح" },
  flag_week_approved: { fr: "Semaine déjà validée", ar: "الأسبوع مُعتمد مسبقًا" },
  synced: { fr: "Envoyé", ar: "أُرسل" },
  failed: { fr: "Refusé", ar: "مرفوض" },
  src_device: { fr: "Pointeuse", ar: "آلة البصمة" },
  src_mobile: { fr: "Téléphone", ar: "الهاتف" },
  src_manual: { fr: "Correction", ar: "تصحيح" },
  src_import: { fr: "Import", ar: "استيراد" },
  dir_in: { fr: "Entrée", ar: "دخول" },
  dir_out: { fr: "Sortie", ar: "خروج" },
  dir_break_start: { fr: "Début pause", ar: "بداية استراحة" },
  dir_break_end: { fr: "Fin pause", ar: "نهاية استراحة" },
  offline_banner: { fr: "Serveur injoignable. Vos pointages sont enregistrés sur le téléphone et envoyés plus tard.", ar: "تعذّر الوصول إلى الخادم. تُحفظ تسجيلاتك على الهاتف وتُرسل لاحقًا." },

  // Sync
  sync_title: { fr: "Synchronisation", ar: "المزامنة" },
  sync_now: { fr: "Synchroniser maintenant", ar: "مزامنة الآن" },
  syncing: { fr: "Envoi en cours…", ar: "جارٍ الإرسال…" },
  sync_last: { fr: "Dernière synchronisation :", ar: "آخر مزامنة:" },
  sync_never: { fr: "Pas encore synchronisé avec le serveur.", ar: "لم تتم المزامنة مع الخادم بعد." },
  sync_loading: { fr: "Lecture des pointages gardés sur le téléphone…", ar: "جارٍ قراءة التسجيلات المحفوظة على الهاتف…" },
  sync_all_sent: { fr: "Tous vos pointages sont envoyés.", ar: "أُرسلت كل تسجيلاتك." },
  sync_retry: { fr: "Le serveur n'a pas répondu. Nouvel essai automatique.", ar: "لم يستجب الخادم. ستُعاد المحاولة تلقائيًا." },
  relogin_title: { fr: "Session expirée", ar: "انتهت الجلسة" },
  relogin_text: { fr: "Reconnectez-vous. Vos pointages sont gardés sur le téléphone et seront envoyés ensuite.", ar: "أعد تسجيل الدخول. تسجيلاتك محفوظة على الهاتف وستُرسل بعد ذلك." },
  relogin: { fr: "Se reconnecter", ar: "إعادة تسجيل الدخول" },
  relogin_banner: { fr: "Session expirée. Touchez ici pour vous reconnecter.", ar: "انتهت الجلسة. اضغط هنا لإعادة تسجيل الدخول." },
  relogin_same: { fr: "Reconnectez-vous avec le même compte pour envoyer les pointages gardés sur ce téléphone.", ar: "سجّل الدخول بنفس الحساب لإرسال التسجيلات المحفوظة على هذا الهاتف." },
  refused_title: { fr: "refusé par le serveur", ar: "رفضه الخادم" },
  refused_help: { fr: "Si ce pointage est juste, signalez un oubli dans « Heures ».", ar: "إذا كان هذا التسجيل صحيحًا، أبلغ عن نسيان في «ساعاتي»." },
  remove: { fr: "Retirer de la liste", ar: "إزالة من القائمة" },
  storage_corrupt: { fr: "Des pointages en attente n'ont pas pu être relus. Une copie est gardée sur le téléphone : prévenez votre service RH.", ar: "تعذّرت قراءة تسجيلات في الانتظار. توجد نسخة محفوظة على الهاتف: أعلم الموارد البشرية." },
  storage_write: { fr: "Le téléphone n'arrive pas à enregistrer (stockage plein ?). Gardez l'application ouverte jusqu'à l'envoi de vos pointages.", ar: "الهاتف لا يستطيع الحفظ (التخزين ممتلئ؟). أبقِ التطبيق مفتوحًا حتى تُرسل تسجيلاتك." },
  clock_skew: { fr: "L'heure de ce téléphone est décalée. Le serveur corrigera l'heure de vos pointages ; réglez l'heure du téléphone sur « automatique ».", ar: "ساعة هذا الهاتف غير مضبوطة. سيصحّح الخادم توقيت تسجيلاتك؛ اضبط ساعة الهاتف على «تلقائي»." },
  offline_needed: { fr: "Cette demande a besoin du réseau. Elle n'est pas envoyée ; réessayez dès le retour de la connexion.", ar: "هذا الطلب يحتاج إلى الشبكة. لم يُرسل؛ أعد المحاولة عند عودة الاتصال." },
  maybe_sent: { fr: "Le serveur n'a pas répondu. Vérifiez la liste avant de renvoyer : la demande est peut-être déjà partie.", ar: "لم يستجب الخادم. تحقّق من القائمة قبل إعادة الإرسال: ربما أُرسل الطلب." },
  data_from: { fr: "Hors connexion · dernière mise à jour :", ar: "بدون اتصال · آخر تحديث:" },
  data_old: { fr: "Serveur injoignable · dernière mise à jour :", ar: "تعذّر الوصول إلى الخادم · آخر تحديث:" },
  simulate_offline: { fr: "Simuler une coupure réseau", ar: "محاكاة انقطاع الشبكة" },
  simulate_offline_sub: { fr: "Démo : pointez sans connexion, puis rétablissez-la.", ar: "تجربة: سجّل بدون اتصال ثم أعد الاتصال." },
  demo_banner: { fr: "Mode démo · données d'exemple", ar: "وضع تجريبي · بيانات للتجربة" },

  // Planning
  plan_title: { fr: "Mon planning", ar: "تخطيطي" },
  this_week: { fr: "Cette semaine", ar: "هذا الأسبوع" },
  next_week: { fr: "Semaine prochaine", ar: "الأسبوع القادم" },
  prev_week: { fr: "Semaine précédente", ar: "الأسبوع الماضي" },
  week_of: { fr: "Semaine du", ar: "أسبوع" },
  break_min: { fr: "pause", ar: "استراحة" },
  ends_next_day: { fr: "Finit le lendemain", ar: "تنتهي في اليوم الموالي" },
  not_published: { fr: "Le planning de cette semaine n'est pas encore publié.", ar: "لم يُنشر تخطيط هذا الأسبوع بعد." },
  on_leave: { fr: "Congé", ar: "إجازة" },
  holiday: { fr: "Jour férié", ar: "عطلة رسمية" },
  today: { fr: "Aujourd'hui", ar: "اليوم" },
  total_planned: { fr: "Prévu", ar: "مبرمج" },
  kind_morning: { fr: "Matin", ar: "صباح" },
  kind_midday: { fr: "Journée", ar: "نهار" },
  kind_evening: { fr: "Soir", ar: "مساء" },
  kind_night: { fr: "Nuit", ar: "ليل" },

  // Hours
  hours_title: { fr: "Mes heures", ar: "ساعاتي" },
  worked: { fr: "Travaillé", ar: "عمل" },
  overtime: { fr: "Heures sup.", ar: "ساعات إضافية" },
  late: { fr: "Retards", ar: "تأخيرات" },
  late_one: { fr: "Retard de", ar: "تأخير" },
  night: { fr: "Nuit", ar: "ليل" },
  missing_punch: { fr: "Pointage manquant", ar: "تسجيل ناقص" },
  report_missing: { fr: "Signaler un oubli", ar: "أبلغ عن نسيان" },
  week_approved: { fr: "Semaine validée par votre responsable", ar: "صادق مسؤولك على هذا الأسبوع" },
  absent: { fr: "Absent", ar: "غائب" },
  fix_title: { fr: "Signaler un pointage oublié", ar: "الإبلاغ عن تسجيل منسي" },
  fix_day: { fr: "Jour", ar: "اليوم" },
  fix_time: { fr: "Heure (HH:MM)", ar: "الساعة (HH:MM)" },
  fix_dir: { fr: "Type", ar: "النوع" },
  fix_reason: { fr: "Motif", ar: "السبب" },
  fix_reason_ph: { fr: "Ex. : badge oublié, pointeuse en panne", ar: "مثال: نسيت البصمة، الآلة معطّلة" },
  send: { fr: "Envoyer", ar: "إرسال" },
  fix_sent: { fr: "Demande envoyée à votre responsable", ar: "أُرسل الطلب إلى مسؤولك" },
  my_fixes: { fr: "Mes demandes de correction", ar: "طلبات التصحيح" },
  invalid_time: { fr: "Heure invalide (ex. 08:05)", ar: "ساعة غير صحيحة (مثال 08:05)" },
  reason_required: { fr: "Indiquez un motif", ar: "اذكر السبب" },
  st_pending: { fr: "En attente", ar: "قيد الانتظار" },
  st_approved: { fr: "Acceptée", ar: "مقبول" },
  st_rejected: { fr: "Refusée", ar: "مرفوض" },
  st_cancelled: { fr: "Annulée", ar: "ملغى" },

  // Leave
  leave_title: { fr: "Mes congés", ar: "إجازاتي" },
  days: { fr: "jours", ar: "أيام" },
  day: { fr: "jour", ar: "يوم" },
  request_leave: { fr: "Demander un congé", ar: "اطلب إجازة" },
  my_requests: { fr: "Mes demandes", ar: "طلباتي" },
  no_requests: { fr: "Aucune demande pour l'instant.", ar: "لا توجد طلبات بعد." },
  leave_type: { fr: "Type de congé", ar: "نوع الإجازة" },
  from: { fr: "Du", ar: "من" },
  to: { fr: "Au", ar: "إلى" },
  half_day: { fr: "Demi-journée", ar: "نصف يوم" },
  reason_opt: { fr: "Commentaire (facultatif)", ar: "ملاحظة (اختياري)" },
  leave_sent: { fr: "Demande envoyée", ar: "أُرسل الطلب" },
  withdraw: { fr: "Retirer", ar: "سحب" },
  withdrawn: { fr: "Demande retirée", ar: "تم سحب الطلب" },
  invalid_dates: { fr: "Dates invalides (AAAA-MM-JJ, fin après début)", ar: "تواريخ غير صحيحة (سنة-شهر-يوم، النهاية بعد البداية)" },
  insufficient_balance: { fr: "Solde insuffisant pour cette demande.", ar: "الرصيد غير كافٍ لهذا الطلب." },
  pending_days: { fr: "en attente", ar: "قيد الانتظار" },
  team_off: { fr: "Collègues absents", ar: "زملاء غائبون" },
  days_left: { fr: "jours restants", ar: "يوم متبقٍ" },
  pick_days: { fr: "Touchez les jours que vous voulez prendre.", ar: "المس الأيام التي تريدها." },
  request_days: { fr: "Demander ces jours", ar: "اطلب هذه الأيام" },
  month_prev: { fr: "Mois précédent", ar: "الشهر السابق" },
  month_next: { fr: "Mois suivant", ar: "الشهر التالي" },
  day_before: { fr: "Un jour plus tôt", ar: "يوم قبل" },
  day_after: { fr: "Un jour plus tard", ar: "يوم بعد" },
  colleague_off: { fr: "Collègue absent", ar: "زميل غائب" },

  // Notifications / profile
  notifications: { fr: "Notifications", ar: "الإشعارات" },
  mark_all_read: { fr: "Tout marquer comme lu", ar: "تعليم الكل كمقروء" },
  no_notifications: { fr: "Rien de nouveau.", ar: "لا جديد." },
  n_leave_approved: { fr: "Votre congé est accepté", ar: "تم قبول إجازتك" },
  n_leave_rejected: { fr: "Votre congé est refusé", ar: "تم رفض إجازتك" },
  n_leave_cancelled: { fr: "Votre congé est annulé", ar: "تم إلغاء إجازتك" },
  n_fix_approved: { fr: "Correction acceptée", ar: "تم قبول التصحيح" },
  n_fix_rejected: { fr: "Correction refusée", ar: "تم رفض التصحيح" },
  n_shifts_published: { fr: "Nouveau planning publié", ar: "نُشر تخطيط جديد" },
  n_open_shift: { fr: "Un poste est à pourvoir", ar: "مناوبة متاحة" },
  n_doc_shared: { fr: "Nouveau document", ar: "وثيقة جديدة" },
  unread: { fr: "Non lu", ar: "غير مقروء" },
  n_other: { fr: "Nouvelle information", ar: "معلومة جديدة" },
  profile: { fr: "Profil", ar: "الملف الشخصي" },
  language: { fr: "Langue", ar: "اللغة" },
  lang_restart: { fr: "L'application va redémarrer pour changer la langue.", ar: "سيُعاد تشغيل التطبيق لتغيير اللغة." },
  company: { fr: "Entreprise", ar: "الشركة" },
  server: { fr: "Serveur", ar: "الخادم" },
  version: { fr: "Version", ar: "الإصدار" },
  sign_out: { fr: "Se déconnecter", ar: "تسجيل الخروج" },
  leave_demo: { fr: "Quitter la démo", ar: "الخروج من النسخة التجريبية" },
  sign_out_queued: {
    fr: "Des pointages ne sont pas encore envoyés. Si vous vous déconnectez, ils restent sur ce téléphone et ne partiront que lorsque vous vous reconnecterez ici avec ce compte. Synchronisez d'abord si vous avez du réseau.",
    ar: "بعض التسجيلات لم تُرسل بعد. إذا خرجت تبقى على هذا الهاتف ولن تُرسل إلا عند دخولك من جديد هنا بهذا الحساب. قم بالمزامنة أولًا إن كانت الشبكة متوفرة.",
  },
  sign_out_anyway: { fr: "Se déconnecter quand même", ar: "الخروج على أي حال" },
  privacy: { fr: "Vie privée", ar: "الخصوصية" },
  privacy_text: {
    fr: "Waqti ne prend votre position qu'au moment où vous pointez, pour vérifier que vous êtes sur votre site. Aucune empreinte ni photo n'est enregistrée par l'application. Votre employeur est responsable du traitement (loi 2004-63). Pour toute demande d'accès ou de suppression, contactez votre service RH.",
    ar: "لا يأخذ وقتي موقعك إلا لحظة التسجيل للتأكد من وجودك في موقع العمل. لا يحفظ التطبيق أي بصمة أو صورة. مشغّلك هو المسؤول عن معالجة البيانات (القانون 2004-63). لأي طلب نفاذ أو حذف، اتصل بالموارد البشرية.",
  },
  delete_account: { fr: "Demander la suppression de mon compte", ar: "طلب حذف حسابي" },
  delete_account_text: { fr: "Votre compte est géré par votre employeur. Demandez la suppression à votre service RH.", ar: "حسابك يديره مشغّلك. اطلب الحذف من الموارد البشرية." },
  retry: { fr: "Réessayer", ar: "أعد المحاولة" },
  loading: { fr: "Chargement…", ar: "جارٍ التحميل…" },
  close: { fr: "Fermer", ar: "إغلاق" },
} as const;

export type Key = keyof typeof S;
export const strings = S;

const MONTHS = {
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  // Tunisian (Maghreb) month names
  ar: ["جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان", "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
};
const MONTHS_SHORT_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const WEEKDAYS = {
  fr: ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"],
  ar: ["الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
};
const WEEKDAYS_SHORT = {
  fr: ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"],
  ar: ["الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
};

const parse = (d: string) => new Date(`${d}T12:00:00Z`);
const dow = (d: string) => (parse(d).getUTCDay() + 6) % 7;

/** Arabic has its own words for one, two, three to ten, and more. Hermes has no
    Intl.PluralRules on iOS, so the rule is written here. */
export function arForm(n: number): "one" | "two" | "few" | "many" {
  if (n === 1) return "one";
  if (n === 2) return "two";
  const r = n % 100;
  return r >= 3 && r <= 10 ? "few" : "many";
}

const punchesAr = (n: number) => ({ one: "تسجيل واحد", two: "تسجيلان", few: `${n} تسجيلات`, many: `${n} تسجيلًا` })[arForm(n)];

export const fmt = {
  weekday: (d: string, lang: Lang) => WEEKDAYS[lang][dow(d)],
  weekdayShort: (d: string, lang: Lang) => WEEKDAYS_SHORT[lang][dow(d)],
  /** "mercredi 9 décembre" / "الأربعاء 9 ديسمبر" */
  longDate: (d: string, lang: Lang, withWeekday = true) => {
    const x = parse(d);
    const s = `${x.getUTCDate()} ${MONTHS[lang][x.getUTCMonth()]}`;
    return withWeekday ? `${WEEKDAYS[lang][dow(d)]} ${s}` : s;
  },
  shortDate: (d: string, lang: Lang) => {
    const x = parse(d);
    return `${x.getUTCDate()} ${(lang === "fr" ? MONTHS_SHORT_FR : MONTHS.ar)[x.getUTCMonth()]}`;
  },
  /** "janvier 2027" / "جانفي 2027" */
  month: (d: string, lang: Lang) => `${MONTHS[lang][parse(d).getUTCMonth()]} ${d.slice(0, 4)}`,
  /** The head of a calendar's column: "L", "M"... / "إث", "ثل"... */
  weekdayLetter: (d: string, lang: Lang) => (lang === "ar" ? ["إث", "ثل", "أر", "خم", "جم", "سب", "أح"][dow(d)] : WEEKDAYS.fr[dow(d)][0].toUpperCase()),
  /** 125 → "2 h 05" / "2 س 05 د" */
  duration: (min: number, lang: Lang) => {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const r = String(m % 60).padStart(2, "0");
    // Arabic: each number followed by its own unit ("43 س 30 د"), so the
    // right-to-left order reads correctly without bidi marks.
    return lang === "ar" ? `${h} س ${r} د` : `${h} h ${r}`;
  },
  /** For narrow tiles: "2 h 05" / "2:05 س" */
  durationShort: (min: number, lang: Lang) => {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const r = String(m % 60).padStart(2, "0");
    return lang === "ar" ? `${h}:${r} س` : `${h} h ${r}`;
  },
  minutes: (n: number, lang: Lang) => `${Math.round(n)} ${lang === "ar" ? "دق" : "min"}`,
  /** 16.5 → "16,5" / "16.5" */
  count: (n: number, lang: Lang) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", lang === "fr" ? "," : ".")),
  days: (n: number, lang: Lang) => {
    if (lang === "fr") return `${fmt.count(n, lang)} ${Math.abs(n) < 2 ? "jour" : "jours"}`;
    if (!Number.isInteger(n)) return `${fmt.count(n, lang)} يوم`;
    return { one: "يوم واحد", two: "يومان", few: `${n} أيام`, many: `${n} يومًا` }[arForm(n)];
  },
  /** Punches that wait on the phone. */
  queued: (n: number, lang: Lang) =>
    lang === "fr"
      ? n === 1 ? "1 pointage sur le téléphone, pas encore envoyé" : `${n} pointages sur le téléphone, pas encore envoyés`
      : `${punchesAr(n)} على الهاتف في انتظار الإرسال`,
  /** The same, for someone else who signed in on this phone. */
  othersQueued: (n: number, lang: Lang) =>
    lang === "fr"
      ? n === 1
        ? "1 pointage d'un autre compte est gardé sur ce téléphone. Il partira quand ce compte se reconnectera."
        : `${n} pointages d'un autre compte sont gardés sur ce téléphone. Ils partiront quand ce compte se reconnectera.`
      : `على هذا الهاتف ${punchesAr(n)} لحساب آخر. يكون الإرسال عند دخول ذلك الحساب من جديد.`,
};

import SwiftUI
import WidgetKit
import CoreText

// L'extension « LiveActivity » porte la carte du duo (Activité en direct, LiveActivityWidget.swift) et, depuis le
// 17/12/2026, les widgets de l'écran d'accueil : la flamme, la semaine, le cercle du jour, le rendez-vous.
// Ce fichier remplace celui d'expo-live-activity (plugins/withLiveActivityScheme.js) : écrire les widgets ici évite
// d'ajouter des fichiers au projet Xcode.
@main
struct LiveActivityWidgetBundle: WidgetBundle {
  var body: some Widget {
    LiveActivityWidget()
    FlammeWidget()
    SemaineWidget()
    CercleWidget()
    RdvWidget()
  }
}

// MARK: - La DA de l'appli (DESIGN.md, src/styles.ts)
//
// Demande de Yllan (17/12) : « la DA de référence, c'est mon application », les références de widgets ne donnent
// que l'idée. Donc : fond Noir Encre #0a0a0a, le blanc comme seule couleur, Inter (chiffres en Black serré, vraie
// unité plus petite et plus grise à côté), étiquettes de champ en capitales grises comme dans l'app, jauge blanche
// de 8 px sur piste #222, pastilles de jours L M M J V S D de l'accueil, logo « Reiz. » de l'en-tête.
// La couleur n'entre que par la flamme (badge illustré), qui peut colorer une lueur derrière elle.

private let groupe = "group.com.yllan.reiz"
private let encre = Color(red: 10 / 255, green: 10 / 255, blue: 10 / 255)
private let piste = Color(red: 34 / 255, green: 34 / 255, blue: 34 / 255)
private let puce = Color(red: 30 / 255, green: 30 / 255, blue: 30 / 255)

/** Inter est rangée dans les images de l'extension (fichiers de données) et inscrite au premier usage. */
private enum Polices {
  static let pret: Bool = {
    for n in ["Inter_600SemiBold", "Inter_700Bold", "Inter_800ExtraBold", "Inter_900Black"] {
      if let a = NSDataAsset(name: n), let p = CGDataProvider(data: a.data as CFData), let f = CGFont(p) {
        CTFontManagerRegisterGraphicsFont(f, nil)
      }
    }
    return true
  }()
}

private enum Graisse: String { case semibold = "Inter-SemiBold", bold = "Inter-Bold", extrabold = "Inter-ExtraBold", black = "Inter-Black" }

private func inter(_ taille: CGFloat, _ g: Graisse) -> Font {
  _ = Polices.pret
  return .custom(g.rawValue, fixedSize: taille)
}

/** Étiquette de champ de l'app (styles.ts inputLabel) : capitales grises, espacées. */
private func etiquette(_ t: String) -> some View {
  Text(t).font(inter(10, .bold)).tracking(1.5).foregroundColor(.white.opacity(0.55)).lineLimit(1)
}

/** En-tête commun : l'étiquette à gauche, « Reiz. » à droite. */
private func entete(_ t: String) -> some View {
  HStack(alignment: .center) {
    etiquette(t)
    Spacer(minLength: 4)
    Image("reiz_mot").resizable().scaledToFit().frame(height: 12).opacity(0.9)
  }
}

/** Un chiffre en Black serré et sa vraie unité, plus petite et plus grise (The Real Numbers Rule). */
private func valeur(_ n: String, _ unite: String, taille: CGFloat) -> some View {
  HStack(alignment: .firstTextBaseline, spacing: 5) {
    Text(n).font(inter(taille, .black)).tracking(-taille * 0.04).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
    if !unite.isEmpty {
      Text(unite).font(inter(taille * 0.32, .semibold)).foregroundColor(.white.opacity(0.45)).lineLimit(1)
    }
  }
}

/** « 2 / 4 » : le chiffre en Black blanc, le total plus petit et plus gris (comme « 7 / 11 » dans l'app). */
private func fraction(_ a: Int, _ b: Int, taille: CGFloat) -> some View {
  HStack(alignment: .firstTextBaseline, spacing: 4) {
    Text("\(a)").font(inter(taille, .black)).tracking(-taille * 0.04).foregroundColor(.white)
    Text("/ \(b)").font(inter(taille * 0.46, .black)).tracking(-taille * 0.015).foregroundColor(.white.opacity(0.4))
  }
  .lineLimit(1)
}

/** La jauge de l'app : piste #222 de 8 px, remplissage blanc. */
private func jauge(_ p: Double) -> some View {
  GeometryReader { g in
    ZStack(alignment: .leading) {
      Capsule().fill(piste)
      // Le blanc qui s'allume sur le noir, comme les jours faits de « Ta semaine ».
      Capsule().fill(Color.white).frame(width: max(8, g.size.width * min(1, max(0, p))))
        .background {
          ZStack {
            Capsule().fill(Color.white).blur(radius: 6).opacity(0.45)
            Capsule().fill(Color.white).blur(radius: 2.5).opacity(0.5)
          }
        }
    }
  }
  .frame(height: 8)
}

private func phrase(_ t: String, fort: Bool = false) -> some View {
  Text(t).font(inter(12, fort ? .bold : .semibold)).foregroundColor(.white.opacity(fort ? 1 : 0.55)).lineLimit(1).minimumScaleFactor(0.8)
}

private extension View {
  /** Le fond : Noir Encre (iOS 17 et plus le demandent par containerBackground). */
  @ViewBuilder func fond(transparent: Bool = false) -> some View {
    let couleur = transparent ? Color.clear : encre
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) { couleur }
    } else {
      self.padding(transparent ? 0 : 14).background(couleur)
    }
  }
}

/** Toucher un widget ouvre sa page dans l'appli : reiz://ouvrir/<destination> (App.tsx, puis Main.tsx). */
private func lien(_ destination: String) -> URL { URL(string: "reiz://ouvrir/\(destination)")! }

private func jourLocal(_ d: Date) -> String {
  let f = DateFormatter()
  f.calendar = Calendar.current
  f.locale = Locale(identifier: "en_US_POSIX")
  f.dateFormat = "yyyy-MM-dd"
  return f.string(from: d)
}

/** Lundi de la semaine de d (00:00). */
private func lundi(_ d: Date) -> Date {
  let cal = Calendar.current
  let j = cal.startOfDay(for: d)
  return cal.date(byAdding: .day, value: -((cal.component(.weekday, from: j) + 5) % 7), to: j) ?? j
}

/** Les prochains minuits, pour qu'un widget change de jour tout seul. */
private func minuits(_ n: Int, from now: Date) -> [Date] {
  let cal = Calendar.current
  let j = cal.startOfDay(for: now)
  return (1...n).compactMap { cal.date(byAdding: .day, value: $0, to: j) }
}

private func lireJSON<T: Decodable>(_ key: String, _ type: T.Type) -> T? {
  guard let s = UserDefaults(suiteName: groupe)?.string(forKey: key), let d = s.data(using: .utf8) else { return nil }
  return try? JSONDecoder().decode(T.self, from: d)
}

// MARK: - La flamme
//
// Un widget iPhone ne joue pas d'animation en boucle : il affiche la flamme fixe de son palier, et s'anime au
// changement (le chiffre défile, la flamme bascule) quand l'appli lui passe une nouvelle séance.
// La règle est celle de l'appli (src/lib/flameCount.ts, supabase/phase56-flamme.sql) : on a droit à 3 jours sans
// poster ; le 4e jour la flamme vit jusqu'à minuit, puis elle s'éteint. Le widget prépare ces jours à l'avance.

private let paliers = [5, 15, 25, 50, 75, 100]

struct FlammeEntry: TimelineEntry {
  let date: Date
  /** nil : l'appli n'a encore rien dit au widget. */
  let count: Int?
  /** Jours depuis la dernière séance, ce jour-là (0 : séance faite aujourd'hui). */
  let since: Int

  var shown: Int { guard let c = count else { return 0 }; return since <= 4 ? c : 0 }
  /** -1 : éteinte ; 0 : la grise (1 à 4) ; 1 à 6 : les flammes de couleur. */
  var tier: Int { shown < 1 ? -1 : paliers.filter { shown >= $0 }.count }
  var image: String { "flamme_\(max(tier, 0))" }
  var dim: Bool { tier < 0 || since == 4 }
}

struct FlammeProvider: TimelineProvider {
  func placeholder(in context: Context) -> FlammeEntry { FlammeEntry(date: Date(), count: 23, since: 0) }

  func getSnapshot(in context: Context, completion: @escaping (FlammeEntry) -> Void) {
    let entries = lire(from: Date())
    completion(context.isPreview && entries.first?.count == nil ? placeholder(in: context) : entries[0])
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<FlammeEntry>) -> Void) {
    let entries = lire(from: Date())
    completion(Timeline(entries: entries, policy: .after(entries.last!.date.addingTimeInterval(60))))
  }

  /** Aujourd'hui, puis chacun des 6 prochains minuits. */
  private func lire(from now: Date) -> [FlammeEntry] {
    let cal = Calendar.current
    guard let box = UserDefaults(suiteName: groupe), box.bool(forKey: "flameKnown") else { return [FlammeEntry(date: now, count: nil, since: 0)] }
    let count = box.integer(forKey: "flameCount")
    let f = DateFormatter()
    f.calendar = cal
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    let last = box.string(forKey: "flameLastDay").flatMap { f.date(from: $0) }
    let today = cal.startOfDay(for: now)
    let since0 = last.map { max(0, cal.dateComponents([.day], from: cal.startOfDay(for: $0), to: today).day ?? 0) } ?? 99
    var out = [FlammeEntry(date: now, count: count, since: since0)]
    for k in 1...6 {
      guard let d = cal.date(byAdding: .day, value: k, to: today) else { break }
      out.append(FlammeEntry(date: d, count: count, since: since0 + k))
    }
    return out
  }
}

struct FlammeWidgetView: View {
  @Environment(\.widgetFamily) var family
  let entry: FlammeEntry

  private var unite: String { entry.shown > 1 ? "séances" : "séance" }
  private var avant: Int { paliers.last { entry.shown >= $0 } ?? 0 }
  private var apres: Int? { paliers.first { $0 > entry.shown } }
  private var progres: Double {
    guard let n = apres else { return 1 }
    return max(0.04, Double(entry.shown - avant) / Double(n - avant))
  }
  private var danger: Bool { entry.tier >= 0 && entry.since == 4 }

  /** La phrase du bas : le danger d'abord, sinon ce qu'il manque pour la flamme suivante. */
  private var objectif: String {
    if entry.count == nil { return "Ouvre Reiz" }
    if entry.tier < 0 { return "Poste pour l'allumer" }
    if entry.since == 4 { return "S'éteint ce soir" }
    if entry.since >= 1 { return "\(5 - entry.since) jours pour poster" }
    guard let n = apres else { return "Flamme maximale" }
    let manque = n - entry.shown
    return manque > 1 ? "Encore \(manque) pour la suivante" : "Encore 1 pour la suivante"
  }

  /** Teinte de la lueur : celle du badge (rose pour 1 à 4, violet pour la bleue, turquoise). */
  private var lueur: Color? {
    switch entry.tier {
    case 1...4: return Color(red: 1, green: 0.36, blue: 0.62)
    case 5: return Color(red: 0.45, green: 0.42, blue: 1)
    case 6: return Color(red: 0.25, green: 0.9, blue: 0.78)
    default: return nil
    }
  }

  var body: some View {
    Group {
      switch family {
      case .accessoryCircular: circulaire
      case .accessoryRectangular: rectangulaire
      case .systemMedium: moyen
      default: petit
      }
    }
    .widgetURL(lien("profil")) // la flamme se voit sur le profil
  }

  private var flamme: some View {
    Image(entry.image)
      .resizable()
      .scaledToFit()
      .opacity(entry.tier < 0 ? 0.28 : entry.dim ? 0.5 : 1)
      .id(entry.image)
      .transition(.scale(scale: 0.6).combined(with: .opacity))
  }

  /** La flamme qui éclaire le fond noir autour d'elle (demande du 17/12). */
  private func flammeLumiere(_ taille: CGFloat) -> some View {
    let force: Double = entry.dim ? 0.4 : 1
    return flamme
      .frame(width: taille, height: taille)
      .background {
        if let c = lueur {
          ZStack {
            Circle()
              .fill(RadialGradient(colors: [c.opacity(0.42 * force), c.opacity(0.14 * force), c.opacity(0)],
                                   center: .center, startRadius: 0, endRadius: taille * 1.25))
              .frame(width: taille * 2.6, height: taille * 2.6)
            Image(entry.image).resizable().scaledToFit()
              .frame(width: taille, height: taille)
              .scaleEffect(1.1)
              .blur(radius: taille * 0.26)
              .saturation(1.5)
              .opacity(0.6 * force)
            Image(entry.image).resizable().scaledToFit()
              .frame(width: taille, height: taille)
              .scaleEffect(1.03)
              .blur(radius: taille * 0.08)
              .saturation(1.3)
              .opacity(0.35 * force)
          }
          .frame(width: taille, height: taille)
        }
      }
  }

  @ViewBuilder private var chiffre: some View {
    let t = Text("\(entry.shown)")
    if #available(iOS 17.0, *) { t.contentTransition(.numericText(value: Double(entry.shown))) } else { t }
  }

  private func chiffreUnite(_ taille: CGFloat) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 5) {
      chiffre.font(inter(taille, .black)).tracking(-taille * 0.04).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
      Text(unite).font(inter(taille * 0.32, .semibold)).foregroundColor(.white.opacity(0.45)).lineLimit(1)
    }
  }

  // Petit : en-tête, la flamme qui éclaire et le chiffre, la jauge vers la flamme suivante et la phrase.
  private var petit: some View {
    VStack(alignment: .leading, spacing: 0) {
      entete("TA FLAMME")
      Spacer(minLength: 0)
      HStack(alignment: .center, spacing: 6) {
        flammeLumiere(48)
        chiffre.font(inter(42, .black)).tracking(-1.7).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
      }
      Spacer(minLength: 0)
      jauge(progres)
      phrase(objectif, fort: danger).padding(.top, 8)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .fond()
  }

  // Moyen : le chiffre et sa phrase à gauche ; à droite les six flammes en échelle (passées allumées, la sienne qui
  // éclaire, les suivantes éteintes) et la jauge jusqu'au palier suivant, avec ses deux bornes.
  private var moyen: some View {
    VStack(alignment: .leading, spacing: 0) {
      entete("TA FLAMME")
      Spacer(minLength: 0)
      HStack(alignment: .center, spacing: 12) {
        VStack(alignment: .leading, spacing: 2) {
          chiffreUnite(46)
          phrase(objectif, fort: danger)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        VStack(spacing: 8) {
          HStack(alignment: .bottom, spacing: 3) {
            ForEach(1...6, id: \.self) { i in echelon(i) }
          }
          .frame(height: 46, alignment: .bottom)
          jauge(progres)
          HStack {
            Text("\(avant)")
            Spacer()
            Text(apres.map { "\($0)" } ?? "max")
          }
          .font(inter(10, .extrabold)).foregroundColor(.white.opacity(0.45))
        }
        .frame(width: 170)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .fond()
  }

  @ViewBuilder private func echelon(_ i: Int) -> some View {
    if i == entry.tier {
      flammeLumiere(42)
    } else {
      Image("flamme_\(i)")
        .resizable()
        .scaledToFit()
        .frame(width: 22, height: 22)
        .grayscale(i < entry.tier ? 0 : 1)
        .opacity(i < entry.tier ? 0.85 : 0.22)
    }
  }

  // Écran verrouillé, rond : la flamme et le chiffre.
  private var circulaire: some View {
    ZStack {
      if #available(iOS 16.0, *) { AccessoryWidgetBackground() }
      VStack(spacing: -2) {
        flamme.frame(width: 30, height: 30)
        chiffre.font(inter(16, .black)).tracking(-0.5)
      }
    }
    .fond(transparent: true)
  }

  // Écran verrouillé, en ligne : flamme, chiffre, phrase.
  private var rectangulaire: some View {
    HStack(spacing: 6) {
      flamme.frame(width: 40, height: 40)
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
          chiffre.font(inter(22, .black)).tracking(-0.8)
          Text(unite).font(inter(12, .semibold)).opacity(0.7)
        }
        Text(objectif).font(inter(12, .semibold)).lineLimit(1).minimumScaleFactor(0.8).opacity(0.85)
      }
      Spacer(minLength: 0)
    }
    .fond(transparent: true)
  }
}

struct FlammeWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ReizFlamme", provider: FlammeProvider()) { entry in
      FlammeWidgetView(entry: entry)
    }
    .configurationDisplayName("Ta flamme")
    .description("Tes séances d'affilée, et le temps qu'il te reste pour la garder.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
  }
}

// MARK: - Ta semaine
//
// Les pastilles L M M J V S D de l'accueil (WeekSplash) : blanche avec la lettre noire quand la séance est faite,
// cerclée de blanc aujourd'hui, la lettre grise sinon. La semaine validée : le rond blanc à coche noire de l'app.
// Données : src/lib/helpers.ts (loadWeekState).

private let lettresJours = ["L", "M", "M", "J", "V", "S", "D"]

struct SemaineData: Codable { let monday: String; let days: [String]; let quota: Int; let weeks: Int }

struct SemaineEntry: TimelineEntry {
  let date: Date
  let data: SemaineData?
  /** Jours postés (0 = lundi) de la semaine de `date`. Vide si la semaine a changé depuis. */
  var faits: Set<Int> {
    guard let d = data, d.monday == jourLocal(lundi(date)) else { return [] }
    let cal = Calendar.current
    let l = lundi(date)
    return Set(d.days.compactMap { j in (0..<7).first { jourLocal(cal.date(byAdding: .day, value: $0, to: l)!) == j } })
  }
  var aujourdhui: Int { (Calendar.current.component(.weekday, from: date) + 5) % 7 }
  var quota: Int { data?.quota ?? 0 }
  var valide: Bool { quota > 0 && faits.count >= quota }
}

struct SemaineProvider: TimelineProvider {
  func placeholder(in context: Context) -> SemaineEntry {
    let l = lundi(Date())
    let jours = [0, 2].map { jourLocal(Calendar.current.date(byAdding: .day, value: $0, to: l)!) }
    return SemaineEntry(date: Date(), data: SemaineData(monday: jourLocal(l), days: jours, quota: 4, weeks: 6))
  }
  func getSnapshot(in context: Context, completion: @escaping (SemaineEntry) -> Void) {
    let d = lireJSON("widget.semaine", SemaineData.self)
    completion(d == nil && context.isPreview ? placeholder(in: context) : SemaineEntry(date: Date(), data: d))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<SemaineEntry>) -> Void) {
    let d = lireJSON("widget.semaine", SemaineData.self)
    let now = Date()
    completion(Timeline(entries: [SemaineEntry(date: now, data: d)] + minuits(7, from: now).map { SemaineEntry(date: $0, data: d) }, policy: .atEnd))
  }
}

struct SemaineView: View {
  @Environment(\.widgetFamily) var family
  let entry: SemaineEntry

  private var texte: String {
    if entry.data == nil { return "Ouvre Reiz" }
    if entry.quota == 0 { return "Aucun rythme en cours" }
    if entry.valide { return "Semaine validée" }
    let reste = entry.quota - entry.faits.count
    return reste > 1 ? "Encore \(reste) cette semaine" : "Encore 1 cette semaine"
  }

  private func pastille(_ i: Int, _ taille: CGFloat) -> some View {
    let fait = entry.faits.contains(i)
    let auj = i == entry.aujourdhui
    return ZStack {
      Circle().fill(fait ? Color.white : Color.clear)
      if auj && !fait { Circle().strokeBorder(Color.white, lineWidth: 1.5) }
      Text(lettresJours[i])
        .font(inter(taille * 0.45, .extrabold))
        .foregroundColor(fait ? .black : auj ? .white : .white.opacity(0.45))
    }
    .frame(width: taille, height: taille)
    .background { if fait { halo(taille) } }
  }

  /** Le blanc qui s'allume sur la carte noire (demande du 17/12) : un large flou doux et un plus serré. */
  private func halo(_ taille: CGFloat) -> some View {
    ZStack {
      Circle().fill(Color.white).frame(width: taille, height: taille).blur(radius: taille * 0.45).opacity(0.45)
      Circle().fill(Color.white).frame(width: taille, height: taille).blur(radius: taille * 0.16).opacity(0.5)
    }
  }

  /** Le rond blanc à coche noire de l'app (semaine validée). */
  private var coche: some View {
    ZStack {
      Circle().fill(Color.white)
      Image(systemName: "checkmark").font(.system(size: 11, weight: .black)).foregroundColor(.black)
    }
    .frame(width: 22, height: 22)
    .background { halo(22) }
  }

  private var compte: some View {
    HStack(alignment: .center, spacing: 8) {
      fraction(entry.faits.count, max(entry.quota, entry.faits.count), taille: family == .systemMedium ? 46 : 42)
      if entry.valide { coche }
    }
  }

  var body: some View {
    if family == .systemMedium {
      VStack(alignment: .leading, spacing: 0) {
        entete("TA SEMAINE")
        Spacer(minLength: 0)
        HStack(alignment: .center) {
          VStack(alignment: .leading, spacing: 2) {
            compte
            phrase(texte, fort: entry.valide)
          }
          Spacer(minLength: 8)
          VStack(alignment: .trailing, spacing: 10) {
            HStack(spacing: 5) { ForEach(0..<7, id: \.self) { pastille($0, 21) } }
            if let w = entry.data?.weeks, w > 0 {
              HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text("\(w)").font(inter(15, .black)).foregroundColor(.white)
                Text(w > 1 ? "semaines d'affilée" : "semaine validée").font(inter(11, .semibold)).foregroundColor(.white.opacity(0.45))
              }
            }
          }
        }
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .fond()
    } else {
      VStack(alignment: .leading, spacing: 0) {
        entete("TA SEMAINE")
        Spacer(minLength: 0)
        compte
        Spacer(minLength: 0)
        HStack(spacing: 2) { ForEach(0..<7, id: \.self) { pastille($0, 17) } }
        phrase(texte, fort: entry.valide).padding(.top, 8)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .fond()
    }
  }
}

struct SemaineWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ReizSemaine", provider: SemaineProvider()) { SemaineView(entry: $0).widgetURL(lien("objectifs")) }
      .configurationDisplayName("Ta semaine")
      .description("Tes séances de la semaine, jour par jour, face à ton rythme.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}

// MARK: - Ton cercle
//
// Qui de ton cercle a posté aujourd'hui : les visages de l'app (ronds #222, initiale en gras faute de photo), en
// couleur quand l'ami a posté, éteints sinon. Données : src/lib/circleWidget.ts.

struct CercleFace: Codable { let id: String; let name: String; let posted: Bool; let off: Bool }
struct CercleData: Codable { let day: String; let myPosted: Bool; let faces: [CercleFace] }

struct CercleEntry: TimelineEntry {
  let date: Date
  let data: CercleData?
  /** Gardé un autre jour : les mêmes visages, mais personne n'a encore posté. */
  var dujour: Bool { data?.day == jourLocal(date) }
  var faces: [CercleFace] { data?.faces ?? [] }
  func posted(_ f: CercleFace) -> Bool { dujour && f.posted }
  var nb: Int { faces.filter { posted($0) }.count }
  var moi: Bool { dujour && (data?.myPosted ?? false) }
}

struct CercleProvider: TimelineProvider {
  func placeholder(in context: Context) -> CercleEntry {
    let noms = ["Eden", "Levana", "Noah", "Sarah", "Adam", "Lina"]
    return CercleEntry(date: Date(), data: CercleData(day: jourLocal(Date()), myPosted: false,
      faces: noms.enumerated().map { CercleFace(id: "x\($0.offset)", name: $0.element, posted: $0.offset < 4, off: false) }))
  }
  func getSnapshot(in context: Context, completion: @escaping (CercleEntry) -> Void) {
    let d = lireJSON("widget.cercle", CercleData.self)
    completion(d == nil && context.isPreview ? placeholder(in: context) : CercleEntry(date: Date(), data: d))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<CercleEntry>) -> Void) {
    let d = lireJSON("widget.cercle", CercleData.self)
    let now = Date()
    completion(Timeline(entries: [CercleEntry(date: now, data: d)] + minuits(2, from: now).map { CercleEntry(date: $0, data: d) }, policy: .atEnd))
  }
}

/** La photo d'un ami rangée par l'appli (avatars/<id>.jpg), sinon son initiale sur le rond #222 de l'app. */
struct Visage: View {
  let face: CercleFace
  let allume: Bool
  let taille: CGFloat
  private var photo: UIImage? {
    guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupe) else { return nil }
    return UIImage(contentsOfFile: dir.appendingPathComponent("avatars/\(face.id).jpg").path)
  }
  var body: some View {
    ZStack {
      Circle().fill(piste)
      if let p = photo {
        Image(uiImage: p).resizable().scaledToFill()
      } else {
        Text(String(face.name.prefix(1)).uppercased()).font(inter(taille * 0.38, .bold)).foregroundColor(.white)
      }
    }
    .frame(width: taille, height: taille)
    .clipShape(Circle())
    .grayscale(allume ? 0 : 1)
    .opacity(allume ? 1 : 0.3)
    .overlay(Circle().stroke(encre, lineWidth: 2))
  }
}

struct CercleView: View {
  @Environment(\.widgetFamily) var family
  let entry: CercleEntry

  private var attendus: [CercleFace] { entry.faces.filter { !$0.off || entry.posted($0) } }
  private var complet: Bool { !attendus.isEmpty && attendus.allSatisfy { entry.posted($0) } }
  private var texte: String {
    if entry.data == nil { return "Ouvre Reiz" }
    if entry.faces.isEmpty { return "Ajoute des amis" }
    if complet && entry.moi { return "Cercle complet" }
    if complet { return "Il ne manque plus que toi" }
    if entry.nb == 0 { return entry.moi ? "Tu as ouvert le bal" : "Personne n'a encore posté" }
    return entry.moi ? "Tu as posté aujourd'hui" : "Et toi, tu postes ?"
  }
  /** Ceux qui ont posté d'abord. */
  private var rangee: [CercleFace] { entry.faces.sorted { entry.posted($0) && !entry.posted($1) } }

  /** Les visages de ceux qui ont posté s'allument sur le noir. Les halos sont dessinés sous toute la rangée : posés
   *  visage par visage, celui de droite blanchirait la photo de son voisin. */
  private func pile(_ n: Int, _ taille: CGFloat) -> some View {
    ZStack(alignment: .leading) {
      HStack(spacing: -taille * 0.28) {
        ForEach(Array(rangee.prefix(n).enumerated()), id: \.offset) { _, f in
          ZStack {
            if entry.posted(f) {
              Circle().fill(Color.white).blur(radius: taille * 0.4).opacity(0.38)
              Circle().fill(Color.white).blur(radius: taille * 0.12).opacity(0.4)
            }
          }
          .frame(width: taille, height: taille)
        }
      }
      rangeeVisages(n, taille)
    }
  }

  private func rangeeVisages(_ n: Int, _ taille: CGFloat) -> some View {
    HStack(spacing: -taille * 0.28) {
      ForEach(Array(rangee.prefix(n).enumerated()), id: \.offset) { _, f in
        Visage(face: f, allume: entry.posted(f), taille: taille)
      }
      if entry.faces.count > n {
        ZStack {
          Circle().fill(puce)
          Text("+\(entry.faces.count - n)").font(inter(taille * 0.32, .bold)).foregroundColor(.white)
        }
        .frame(width: taille, height: taille)
        .overlay(Circle().stroke(encre, lineWidth: 2))
      }
    }
  }

  var body: some View {
    if family == .systemMedium {
      VStack(alignment: .leading, spacing: 0) {
        entete("TON CERCLE AUJOURD'HUI")
        Spacer(minLength: 0)
        HStack(alignment: .center) {
          VStack(alignment: .leading, spacing: 2) {
            fraction(entry.nb, entry.faces.count, taille: 46)
            phrase(texte, fort: complet && entry.moi)
          }
          Spacer(minLength: 8)
          pile(5, 38)
        }
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .fond()
    } else {
      VStack(alignment: .leading, spacing: 0) {
        entete("TON CERCLE")
        Spacer(minLength: 0)
        fraction(entry.nb, entry.faces.count, taille: 42)
        pile(4, 28).padding(.top, 4)
        Spacer(minLength: 0)
        phrase(texte, fort: complet && entry.moi)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .fond()
    }
  }
}

struct CercleWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ReizCercle", provider: CercleProvider()) { CercleView(entry: $0).widgetURL(lien("cercle")) }
      .configurationDisplayName("Ton cercle")
      .description("Qui de ton cercle a déjà posté aujourd'hui.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}

// MARK: - Ton rendez-vous
//
// L'heure où tu t'entraînes d'habitude, apprise par le serveur (rdv_profile, phase 55) : le jour, l'heure en grand,
// et un compte à rebours qui avance tout seul. Données : src/lib/rendezVous.ts.

struct RdvData: Codable { let minutes: Int; let days: [Int] }

/** Le prochain rendez-vous après `d` (jours 1 = lundi ; aucun jour = tous les jours). Une heure de grâce : à 19 h 30,
 *  le rendez-vous de 19 h est encore « en cours ». */
private func prochainRdv(_ r: RdvData, apres d: Date) -> Date? {
  let cal = Calendar.current
  let j0 = cal.startOfDay(for: d)
  for k in 0...7 {
    guard let j = cal.date(byAdding: .day, value: k, to: j0) else { continue }
    let num = (cal.component(.weekday, from: j) + 5) % 7 + 1
    if !r.days.isEmpty && !r.days.contains(num) { continue }
    let t = j.addingTimeInterval(TimeInterval(r.minutes * 60))
    if t.addingTimeInterval(3600) > d { return t }
  }
  return nil
}

struct RdvEntry: TimelineEntry { let date: Date; let data: RdvData? }

struct RdvProvider: TimelineProvider {
  func placeholder(in context: Context) -> RdvEntry { RdvEntry(date: Date(), data: RdvData(minutes: 19 * 60, days: [2, 4, 6])) }
  func getSnapshot(in context: Context, completion: @escaping (RdvEntry) -> Void) {
    let d = lireJSON("widget.rdv", RdvData.self)
    completion(d == nil && context.isPreview ? placeholder(in: context) : RdvEntry(date: Date(), data: d))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<RdvEntry>) -> Void) {
    let d = lireJSON("widget.rdv", RdvData.self)
    let now = Date()
    var entries = [RdvEntry(date: now, data: d)]
    // Une étape à l'heure du rendez-vous (« C'est l'heure ») et une heure après (on passe au suivant).
    var t = now
    if let d = d {
      for _ in 0..<6 {
        guard let p = prochainRdv(d, apres: t) else { break }
        if p > now { entries.append(RdvEntry(date: p, data: d)) }
        let fin = p.addingTimeInterval(3601)
        entries.append(RdvEntry(date: fin, data: d))
        t = fin
      }
    }
    completion(Timeline(entries: entries, policy: .atEnd))
  }
}

struct RdvView: View {
  @Environment(\.widgetFamily) var family
  let entry: RdvEntry

  private var prochain: Date? { entry.data.flatMap { prochainRdv($0, apres: entry.date) } }
  private var maintenant: Bool { prochain.map { $0 <= entry.date } ?? false }

  private var jour: String {
    guard let p = prochain else { return "" }
    let cal = Calendar.current
    if cal.isDate(p, inSameDayAs: entry.date) { return "Aujourd'hui" }
    if let dem = cal.date(byAdding: .day, value: 1, to: entry.date), cal.isDate(p, inSameDayAs: dem) { return "Demain" }
    let f = DateFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.dateFormat = "EEEE"
    return f.string(from: p).capitalized
  }

  /** « 19 » et « h », ou « 7 h 30 » d'un bloc. */
  private var heure: (String, String) {
    guard let m = entry.data?.minutes else { return ("", "") }
    let r = (m + 2) / 5 * 5
    let h = (r / 60) % 24, mm = r % 60
    return mm == 0 ? ("\(h)", "h") : ("\(h) h \(String(format: "%02d", mm))", "")
  }

  @ViewBuilder private var reste: some View {
    if maintenant {
      Text("C'est l'heure").font(inter(12, .bold)).foregroundColor(.white)
    } else if let p = prochain {
      (Text("dans ") + Text(p, style: .relative)).font(inter(12, .semibold)).foregroundColor(.white.opacity(0.55))
    }
  }

  var body: some View {
    if family == .accessoryRectangular {
      VStack(alignment: .leading, spacing: 0) {
        Text("RENDEZ-VOUS").font(inter(10, .bold)).tracking(1.2).opacity(0.7)
        if entry.data == nil {
          Text("Reiz apprend ton heure").font(inter(13, .semibold))
        } else {
          Text("\(jour) à \(heure.0) \(heure.1)").font(inter(17, .black)).lineLimit(1).minimumScaleFactor(0.7)
          reste.lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .fond(transparent: true)
    } else {
      VStack(alignment: .leading, spacing: 0) {
        entete("RENDEZ-VOUS")
        Spacer(minLength: 0)
        if entry.data == nil {
          Text("Reiz apprend encore ton heure").font(inter(15, .bold)).foregroundColor(.white)
          Spacer(minLength: 0)
          phrase("Continue de poster tes séances")
        } else {
          Text(jour).font(inter(14, .bold)).foregroundColor(.white.opacity(0.7))
          // L'heure s'allume sur le noir, comme la jauge et les jours faits.
          valeur(heure.0, heure.1, taille: 42)
            .shadow(color: .white.opacity(0.45), radius: 12)
            .shadow(color: .white.opacity(0.3), radius: 4)
          Spacer(minLength: 0)
          reste.lineLimit(1).minimumScaleFactor(0.8)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .fond()
    }
  }
}

struct RdvWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ReizRdv", provider: RdvProvider()) { RdvView(entry: $0).widgetURL(lien("publier")) }
      .configurationDisplayName("Ton rendez-vous")
      .description("Ta prochaine séance, à l'heure où tu t'entraînes d'habitude.")
      .supportedFamilies([.systemSmall, .accessoryRectangular])
  }
}

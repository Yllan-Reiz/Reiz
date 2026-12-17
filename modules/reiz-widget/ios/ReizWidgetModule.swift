import ExpoModulesCore
import WidgetKit
import UIKit

// Le widget de la flamme (17/12/2026) : l'appli dépose ici sa flamme (le chiffre et le jour de la dernière séance)
// dans le tiroir partagé avec le widget (groupe d'apps), puis demande au widget de se redessiner.
// Le widget lit le même tiroir : plugins/live-activity/LiveActivityWidgetBundle.swift.
let REIZ_GROUP = "group.com.yllan.reiz"

public class ReizWidgetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReizWidget")

    // count : séances d'affilée (0 : pas de flamme). lastDay : « 2026-12-17 », jour de la dernière séance, à l'heure
    // du téléphone ("" si aucune).
    AsyncFunction("setFlame") { (count: Int, lastDay: String) -> Bool in
      guard let box = UserDefaults(suiteName: REIZ_GROUP) else { return false }
      let same = box.object(forKey: "flameCount") as? Int == count && box.string(forKey: "flameLastDay") == lastDay
      box.set(count, forKey: "flameCount")
      box.set(lastDay, forKey: "flameLastDay")
      box.set(true, forKey: "flameKnown")
      if !same, #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
      return !same
    }

    // Les autres widgets (17/12/2026) : la semaine, le cercle du jour, le rendez-vous. Chacun reçoit un texte JSON
    // sous sa clé (« widget.semaine », « widget.cercle », « widget.rdv »), lu par le widget.
    AsyncFunction("setJSON") { (key: String, json: String) -> Bool in
      guard let box = UserDefaults(suiteName: REIZ_GROUP) else { return false }
      if box.string(forKey: key) == json { return false }
      box.set(json, forKey: key)
      if #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
      return true
    }

    // Les photos du cercle : téléchargées une fois, réduites à 120 px, rangées dans le tiroir partagé
    // (avatars/<id>.jpg) pour que le widget les affiche sans réseau. Renvoie le nombre de photos nouvelles.
    AsyncFunction("saveAvatars") { (avatars: [String: String]) async -> Int in
      guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: REIZ_GROUP)?
        .appendingPathComponent("avatars", isDirectory: true) else { return 0 }
      try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      var fresh = 0
      for (id, url) in avatars {
        let file = dir.appendingPathComponent("\(id).jpg")
        let stamp = dir.appendingPathComponent("\(id).url")
        // Le lien signé change à chaque signature : on compare le fichier, sans la signature.
        let base = String(url.split(separator: "?").first ?? Substring(url))
        if (try? String(contentsOf: stamp, encoding: .utf8)) == base, FileManager.default.fileExists(atPath: file.path) { continue }
        guard let u = URL(string: url), let (data, _) = try? await URLSession.shared.data(from: u),
              let img = UIImage(data: data) else { continue }
        let side: CGFloat = 120
        let scale = side / min(img.size.width, img.size.height)
        let size = CGSize(width: img.size.width * scale, height: img.size.height * scale)
        let out = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
          img.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))
        }
        guard let jpg = out.jpegData(compressionQuality: 0.8) else { continue }
        try? jpg.write(to: file)
        try? base.write(to: stamp, atomically: true, encoding: .utf8)
        fresh += 1
      }
      if fresh > 0, #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
      return fresh
    }

    // Déconnexion : le widget revient à « Ouvre Reiz ».
    AsyncFunction("clear") { () -> Void in
      guard let box = UserDefaults(suiteName: REIZ_GROUP) else { return }
      box.removeObject(forKey: "flameCount")
      box.removeObject(forKey: "flameLastDay")
      box.removeObject(forKey: "flameKnown")
      for k in ["widget.semaine", "widget.cercle", "widget.rdv"] { box.removeObject(forKey: k) }
      if #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
    }
  }
}

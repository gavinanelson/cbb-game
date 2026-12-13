use std::fmt;

use serde::{Deserialize, Deserializer, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{kind} must start with {prefix} and contain 8 to 32 lowercase ASCII letters or digits")]
pub struct StableIdError {
    kind: &'static str,
    prefix: &'static str,
}

fn valid_stable_id(value: &str, prefix: &str) -> bool {
    let Some(suffix) = value.strip_prefix(prefix) else {
        return false;
    };
    (8..=32).contains(&suffix.len())
        && suffix
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

macro_rules! stable_id {
    ($name:ident, $kind:literal, $prefix:literal) => {
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
        #[serde(transparent)]
        pub struct $name(String);

        impl $name {
            pub fn new(value: impl Into<String>) -> Result<Self, StableIdError> {
                let value = value.into();
                if !valid_stable_id(&value, $prefix) {
                    return Err(StableIdError {
                        kind: $kind,
                        prefix: $prefix,
                    });
                }
                Ok(Self(value))
            }

            #[must_use]
            pub fn as_str(&self) -> &str {
                &self.0
            }

            #[must_use]
            pub fn into_string(self) -> String {
                self.0
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str(&self.0)
            }
        }

        impl AsRef<str> for $name {
            fn as_ref(&self) -> &str {
                self.as_str()
            }
        }

        impl TryFrom<String> for $name {
            type Error = StableIdError;

            fn try_from(value: String) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }

        impl TryFrom<&str> for $name {
            type Error = StableIdError;

            fn try_from(value: &str) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }

        impl<'de> Deserialize<'de> for $name {
            fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
            where
                D: Deserializer<'de>,
            {
                let value = String::deserialize(deserializer)?;
                Self::new(value).map_err(serde::de::Error::custom)
            }
        }
    };
}

stable_id!(ProgramId, "program ID", "prg_");
stable_id!(ConferenceId, "conference ID", "cnf_");
stable_id!(ArenaId, "arena ID", "arn_");
stable_id!(RivalryId, "rivalry ID", "rvl_");
stable_id!(SaveId, "save ID", "sav_");
stable_id!(SeasonId, "season ID", "ssn_");
stable_id!(RulesetId, "ruleset ID", "rul_");
stable_id!(PlayerId, "player ID", "ply_");
stable_id!(CoachId, "coach ID", "coa_");
stable_id!(GameId, "game ID", "gam_");
stable_id!(BracketId, "bracket ID", "brk_");

#[cfg(test)]
mod tests {
    use super::{ProgramId, SaveId};

    #[test]
    fn accepts_opaque_lowercase_ids() {
        let id = ProgramId::new("prg_00000001").expect("valid program ID");

        assert_eq!(id.as_str(), "prg_00000001");
        assert_eq!(id.to_string(), "prg_00000001");
    }

    #[test]
    fn rejects_display_names_and_wrong_prefixes() {
        assert!(ProgramId::new("prg_CedarVale").is_err());
        assert!(ProgramId::new("team_00000001").is_err());
        assert!(SaveId::new("sav_short").is_err());
    }

    #[test]
    fn validates_ids_during_deserialization() {
        let valid: ProgramId =
            serde_json::from_str("\"prg_00000001\"").expect("valid serialized ID");
        assert_eq!(valid.as_str(), "prg_00000001");

        assert!(serde_json::from_str::<ProgramId>("\"Cedar Vale\"").is_err());
    }
}

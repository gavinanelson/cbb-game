use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::{Result, StorageError};

#[derive(Debug)]
pub(crate) struct AppPaths {
    root: PathBuf,
    backup_directory: PathBuf,
}

impl AppPaths {
    pub(crate) fn new(application_root: &Path, backup_directory: &Path) -> Result<Self> {
        reject_final_symlink(application_root)?;
        let root = fs::canonicalize(application_root)
            .map_err(|error| StorageError::io(application_root, error))?;
        if !root.is_dir() {
            return Err(StorageError::InvalidApplicationRoot(root));
        }
        validate_relative(backup_directory)?;

        let requested_backup_directory = root.join(backup_directory);
        create_owned_directory(&root, backup_directory)?;
        reject_final_symlink(&requested_backup_directory)?;
        let backup_directory = fs::canonicalize(&requested_backup_directory)
            .map_err(|error| StorageError::io(&requested_backup_directory, error))?;
        ensure_contained(&root, &backup_directory)?;

        Ok(Self {
            root,
            backup_directory,
        })
    }

    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    pub(crate) fn backup_directory(&self) -> &Path {
        &self.backup_directory
    }

    pub(crate) fn resolve_existing(&self, candidate: &Path) -> Result<PathBuf> {
        let joined = self.join_candidate(candidate)?;
        reject_final_symlink(&joined)?;
        let resolved =
            fs::canonicalize(&joined).map_err(|error| StorageError::io(&joined, error))?;
        ensure_contained(&self.root, &resolved)?;
        if !resolved.is_file() {
            return Err(StorageError::NotAFile(resolved));
        }
        Ok(resolved)
    }

    pub(crate) fn resolve_target(&self, candidate: &Path) -> Result<PathBuf> {
        let joined = self.join_candidate(candidate)?;
        match fs::symlink_metadata(&joined) {
            Ok(_) => return self.resolve_existing(&joined),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(StorageError::io(&joined, error)),
        }

        let file_name = joined
            .file_name()
            .ok_or_else(|| StorageError::MissingParent(joined.clone()))?;
        let parent = joined
            .parent()
            .ok_or_else(|| StorageError::MissingParent(joined.clone()))?;
        let resolved_parent =
            fs::canonicalize(parent).map_err(|error| StorageError::io(parent, error))?;
        ensure_contained(&self.root, &resolved_parent)?;
        Ok(resolved_parent.join(file_name))
    }

    pub(crate) fn ensure_contained(&self, path: &Path) -> Result<()> {
        ensure_contained(&self.root, path)
    }

    fn join_candidate(&self, candidate: &Path) -> Result<PathBuf> {
        if candidate.is_absolute() {
            if candidate
                .components()
                .any(|component| component == Component::ParentDir)
            {
                return Err(StorageError::InvalidRelativePath(candidate.to_path_buf()));
            }
            return Ok(candidate.to_path_buf());
        }
        validate_relative(candidate)?;
        Ok(self.root.join(candidate))
    }
}

fn create_owned_directory(root: &Path, relative: &Path) -> Result<()> {
    let mut current = root.to_path_buf();
    for component in relative.components() {
        let Component::Normal(component) = component else {
            return Err(StorageError::InvalidRelativePath(relative.to_path_buf()));
        };
        current.push(component);
        match fs::symlink_metadata(&current) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err(StorageError::SymbolicLinkNotAllowed(current));
            }
            Ok(metadata) if !metadata.is_dir() => {
                return Err(StorageError::InvalidApplicationRoot(current));
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                fs::create_dir(&current).map_err(|error| StorageError::io(&current, error))?;
            }
            Err(error) => return Err(StorageError::io(&current, error)),
        }
    }
    Ok(())
}

fn reject_final_symlink(path: &Path) -> Result<()> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            Err(StorageError::SymbolicLinkNotAllowed(path.to_path_buf()))
        }
        Ok(_) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(StorageError::io(path, error)),
    }
}

pub(crate) fn validate_relative(path: &Path) -> Result<()> {
    if path.as_os_str().is_empty()
        || path.is_absolute()
        || path
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err(StorageError::InvalidRelativePath(path.to_path_buf()));
    }
    Ok(())
}

pub(crate) fn ensure_contained(root: &Path, path: &Path) -> Result<()> {
    if !path.starts_with(root) {
        return Err(StorageError::PathOutsideApplicationRoot(path.to_path_buf()));
    }
    Ok(())
}

pub(crate) fn validate_file_name(file_name: &str) -> Result<()> {
    let path = Path::new(file_name);
    if path.components().count() != 1
        || !matches!(path.components().next(), Some(Component::Normal(_)))
        || !file_name.ends_with(".sqlite")
    {
        return Err(StorageError::InvalidBackupFileName(file_name.to_owned()));
    }
    Ok(())
}
